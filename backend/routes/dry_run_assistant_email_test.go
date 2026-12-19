package routes_test

import (
	"backend/testutil"
	"encoding/json"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/hook"
)

const dryRunURL = "/api/surmai/assistant/test"

// A raw message as a mail client saves it, with an attachment.
const flightEml = "From: Traveller <traveller@example.com>\r\n" +
	"To: trips@example.com\r\n" +
	"Subject: Your flight to Paris\r\n" +
	"Date: Mon, 01 Jun 2026 09:00:00 +0000\r\n" +
	"Message-ID: <booking-1@example.com>\r\n" +
	"MIME-Version: 1.0\r\n" +
	"Content-Type: multipart/mixed; boundary=\"b1\"\r\n" +
	"\r\n" +
	"--b1\r\n" +
	"Content-Type: text/plain; charset=utf-8\r\n" +
	"\r\n" +
	"Flight AF007 from JFK to CDG on 1 June at 18:00, arriving 2 June at 07:00.\r\n" +
	"--b1\r\n" +
	"Content-Type: application/pdf\r\n" +
	"Content-Disposition: attachment; filename=\"ticket.pdf\"\r\n" +
	"\r\n" +
	"%PDF-1.4 ticket\r\n" +
	"--b1--\r\n"

// The departure carries a UTC offset, which is what issue #347 is about; the
// arrival is given as UTC, which is what Surmai expects.
const flightAnswer = `{"category":"flight_reservation","flights":[{
  "flight_number":"AF007","confirmation_code":"XYZ789",
  "departure_airport_code":"JFK","arrival_airport_code":"CDG",
  "departure_date":"2026-06-01T18:00:00-04:00","arrival_date":"2026-06-02T07:00:00Z",
  "cost":{"value":420,"currency":"EUR"},"seats":"14C","link":"https://example.com/b",
  "airline":{"name":"Air France","code":"AF"}}]}`

type dryRunResponse struct {
	DryRun bool   `json:"dryRun"`
	Model  string `json:"model"`
	Email  struct {
		Format      string   `json:"format"`
		From        string   `json:"from"`
		Subject     string   `json:"subject"`
		Recipients  []string `json:"recipients"`
		Attachments []struct {
			Name string `json:"name"`
			Size int    `json:"size"`
		} `json:"attachments"`
	} `json:"email"`
	User struct {
		Email  string `json:"email"`
		Source string `json:"source"`
		Found  bool   `json:"found"`
		Id     string `json:"id"`
	} `json:"user"`
	Classification struct {
		Category  string `json:"category"`
		IsBooking bool   `json:"isBooking"`
		Imported  bool   `json:"imported"`
	} `json:"classification"`
	ModelInput  string          `json:"modelInput"`
	RawResponse string          `json:"rawResponse"`
	ParseError  string          `json:"parseError"`
	Extracted   json.RawMessage `json:"extracted"`
	Bookings    []struct {
		Kind       string `json:"kind"`
		WouldSave  bool   `json:"wouldSave"`
		Timestamps []struct {
			Field      string `json:"field"`
			StoredAs   string `json:"storedAs"`
			ModelValue string `json:"modelValue"`
			Parsed     string `json:"parsed"`
			Stored     string `json:"stored"`
			ShownAs    string `json:"shownAs"`
			Offset     string `json:"offset"`
			Flag       string `json:"flag"`
			Message    string `json:"message"`
		} `json:"timestamps"`
		Trip struct {
			Found      bool   `json:"found"`
			TripId     string `json:"tripId"`
			Reason     string `json:"reason"`
			Candidates []struct {
				Id     string `json:"id"`
				Covers bool   `json:"covers"`
				Why    string `json:"why"`
			} `json:"candidates"`
		} `json:"trip"`
		Records []struct {
			Collection string         `json:"collection"`
			Role       string         `json:"role"`
			Fields     map[string]any `json:"fields"`
		} `json:"records"`
	} `json:"bookings"`
	Notes        []string `json:"notes"`
	Instructions string   `json:"instructions"`
}

func dryRunBody(t testing.TB, email, userEmail string) string {
	t.Helper()
	body, err := json.Marshal(map[string]string{"email": email, "userEmail": userEmail})
	if err != nil {
		t.Fatal(err)
	}
	return string(body)
}

func decodeDryRun(t testing.TB, body string) dryRunResponse {
	t.Helper()
	var response dryRunResponse
	if err := json.Unmarshal([]byte(body), &response); err != nil {
		t.Fatalf("could not decode %s: %v", body, err)
	}
	return response
}

// watchWrites fails the test if anything is created, updated or deleted, or
// any mail is sent, from now on. It also returns a check that compares every
// collection's record count with the count now.
func watchWrites(t *testing.T, app *tests.TestApp) func() {
	t.Helper()

	var writes atomic.Int32
	fail := func(action string) func(e *core.ModelEvent) error {
		return func(e *core.ModelEvent) error {
			if e.Model.TableName() != core.LogsTableName {
				writes.Add(1)
				t.Errorf("the dry run tried to %s a %s", action, e.Model.TableName())
			}
			return e.Next()
		}
	}
	app.OnModelCreate().Bind(&hook.Handler[*core.ModelEvent]{Func: fail("create")})
	app.OnModelUpdate().Bind(&hook.Handler[*core.ModelEvent]{Func: fail("update")})
	app.OnModelDelete().Bind(&hook.Handler[*core.ModelEvent]{Func: fail("delete")})
	app.OnMailerSend().BindFunc(func(e *core.MailerEvent) error {
		t.Error("the dry run tried to send an email")
		return e.Next()
	})

	counts := recordCounts(t, app)
	mails := len(app.TestMailer.Messages())

	return func() {
		t.Helper()
		if got := writes.Load(); got != 0 {
			t.Errorf("%d writes were attempted", got)
		}
		for collection, before := range counts {
			if after := recordCounts(t, app)[collection]; after != before {
				t.Errorf("%s has %d records, had %d before the dry run", collection, after, before)
			}
		}
		if got := len(app.TestMailer.Messages()); got != mails {
			t.Errorf("%d emails were sent", got-mails)
		}
	}
}

func recordCounts(t testing.TB, app core.App) map[string]int64 {
	t.Helper()
	collections, err := app.FindAllCollections()
	if err != nil {
		t.Fatal(err)
	}
	counts := map[string]int64{}
	for _, collection := range collections {
		if collection.IsView() {
			continue
		}
		count, err := app.CountRecords(collection)
		if err != nil {
			t.Fatalf("could not count %s: %v", collection.Name, err)
		}
		counts[collection.Name] = count
	}
	return counts
}

func TestDryRunAssistantEmailNeedsASuperuser(t *testing.T) {
	app := testutil.NewApp(t)
	client := testutil.NewClient(t, app)
	stub := testutil.StubAI(t, app, flightAnswer)
	user := testutil.CreateUser(t, app, "traveller@example.com")
	body := dryRunBody(t, flightEml, "")

	if got := client.Request(http.MethodPost, dryRunURL, body, nil).Code; got != http.StatusUnauthorized {
		t.Errorf("anonymous = %d, want 401", got)
	}
	if got := client.Request(http.MethodPost, dryRunURL, body, user).Code; got != http.StatusForbidden {
		t.Errorf("a user = %d, want 403", got)
	}
	if got := stub.Calls.Load(); got != 0 {
		t.Errorf("the model was called %d times for refused requests", got)
	}
}

func TestDryRunAssistantEmailWithoutTheAssistantSetUp(t *testing.T) {
	app := testutil.NewApp(t)
	client := testutil.NewClient(t, app)
	admin := testutil.Superuser(t, app)

	response := client.Request(http.MethodPost, dryRunURL, dryRunBody(t, flightEml, ""), admin)
	if response.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", response.Code)
	}
	if body := testutil.Body(t, response); !strings.Contains(body, "not set up") {
		t.Errorf("body = %s, want it to say the assistant is not set up", body)
	}

	// stored but switched off counts as not set up
	testutil.SetSetting(t, app, "openai_endpoint_config", map[string]any{
		"enabled": false, "endpoint": "http://127.0.0.1:1", "model": "m",
	})
	if got := client.Request(http.MethodPost, dryRunURL, dryRunBody(t, flightEml, ""), admin).Code; got != http.StatusBadRequest {
		t.Errorf("switched off = %d, want 400", got)
	}

	testutil.StubAI(t, app, flightAnswer)
	if got := client.Request(http.MethodPost, dryRunURL, dryRunBody(t, "  \n", ""), admin).Code; got != http.StatusBadRequest {
		t.Errorf("an empty email = %d, want 400", got)
	}
}

func TestDryRunAssistantEmailShowsWhatWouldBeImported(t *testing.T) {
	app := testutil.NewApp(t)
	client := testutil.NewClient(t, app)
	admin := testutil.Superuser(t, app)
	stub := testutil.StubAI(t, app, flightAnswer)
	user := testutil.CreateUser(t, app, "traveller@example.com")
	trip := testutil.CreateTrip(t, app, user, map[string]any{
		"name":      "Paris in June",
		"startDate": "2026-06-01 00:00:00.000Z",
		"endDate":   "2026-06-30 00:00:00.000Z",
	})
	testutil.CreateRecord(t, app, "airlines", map[string]any{"name": "Air France", "code": "AF"})

	assertNothingWritten := watchWrites(t, app)
	response := client.Request(http.MethodPost, dryRunURL, dryRunBody(t, flightEml, ""), admin)
	body := testutil.Body(t, response)
	if response.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", response.Code, body)
	}
	assertNothingWritten()

	result := decodeDryRun(t, body)
	if !result.DryRun || result.Model != "test-model" {
		t.Errorf("dryRun = %v, model = %q", result.DryRun, result.Model)
	}
	if result.Email.Format != "eml" || result.Email.From != "traveller@example.com" || result.Email.Subject != "Your flight to Paris" {
		t.Errorf("email = %+v", result.Email)
	}
	if len(result.Email.Attachments) != 1 || result.Email.Attachments[0].Name != "ticket.pdf" {
		t.Errorf("attachments = %+v", result.Email.Attachments)
	}
	if !result.User.Found || result.User.Id != user.Id || result.User.Source != "from_header" {
		t.Errorf("user = %+v, want the sender", result.User)
	}
	if result.Classification.Category != "flight_reservation" || !result.Classification.IsBooking || !result.Classification.Imported {
		t.Errorf("classification = %+v", result.Classification)
	}
	if result.RawResponse != flightAnswer {
		t.Errorf("rawResponse = %q, want the model's answer as it came", result.RawResponse)
	}
	if result.ModelInput != stub.Input || !strings.Contains(result.ModelInput, "Flight AF007") {
		t.Errorf("modelInput = %q, the model was sent %q", result.ModelInput, stub.Input)
	}
	if !strings.Contains(string(result.Extracted), `"flight_number":"AF007"`) {
		t.Errorf("extracted = %s", result.Extracted)
	}
	if result.Instructions == "" {
		t.Error("the prompt is missing")
	}

	if len(result.Bookings) != 1 {
		t.Fatalf("bookings = %+v", result.Bookings)
	}
	booking := result.Bookings[0]
	if booking.Kind != "flight" || !booking.WouldSave {
		t.Errorf("kind = %q, wouldSave = %v", booking.Kind, booking.WouldSave)
	}
	if !booking.Trip.Found || booking.Trip.TripId != trip.Id || !strings.Contains(booking.Trip.Reason, "Paris in June") {
		t.Errorf("trip = %+v", booking.Trip)
	}
	if len(booking.Trip.Candidates) != 1 || !booking.Trip.Candidates[0].Covers {
		t.Errorf("candidates = %+v", booking.Trip.Candidates)
	}

	// The offset is applied when stored, so 18:00 in New York shows as 22:00.
	departure, arrival := booking.Timestamps[0], booking.Timestamps[1]
	if departure.Field != "departure_date" || departure.StoredAs != "departureTime" {
		t.Errorf("departure trace = %+v", departure)
	}
	if departure.ModelValue != "2026-06-01T18:00:00-04:00" ||
		departure.Parsed != "2026-06-01T18:00:00-04:00" ||
		departure.Stored != "2026-06-01 22:00:00.000Z" ||
		departure.ShownAs != "2026-06-01 22:00" ||
		departure.Offset != "-04:00" ||
		departure.Flag != "offset" {
		t.Errorf("departure trace = %+v", departure)
	}
	if arrival.Stored != "2026-06-02 07:00:00.000Z" || arrival.Offset != "Z" || arrival.Flag != "" {
		t.Errorf("arrival trace = %+v", arrival)
	}

	roles := []string{}
	for _, record := range booking.Records {
		roles = append(roles, record.Collection+"/"+record.Role)
	}
	if strings.Join(roles, ",") != "trip_attachments/attachment,trip_expenses/expense,transportations/booking" {
		t.Fatalf("records = %v", roles)
	}
	flight := booking.Records[2].Fields
	for field, want := range map[string]any{
		"trip":          trip.Id,
		"type":          "flight",
		"origin":        "JFK",
		"destination":   "CDG",
		"departureTime": "2026-06-01 22:00:00.000Z",
		"arrivalTime":   "2026-06-02 07:00:00.000Z",
		"expenseId":     "<new trip_expenses record>",
		"link":          "https://example.com/b",
	} {
		if flight[field] != want {
			t.Errorf("%s = %v, want %v", field, flight[field], want)
		}
	}
	metadata, _ := flight["metadata"].(map[string]any)
	if metadata["flightNumber"] != "AF007" || metadata["seats"] != "14C" || metadata["provider"] == nil {
		t.Errorf("metadata = %v", metadata)
	}
	if expense := booking.Records[1].Fields; expense["name"] != "Flight: JFK -> CDG" || expense["trip"] != trip.Id {
		t.Errorf("expense = %v", expense)
	}
}

func TestDryRunAssistantEmailWithoutAMatchingTrip(t *testing.T) {
	app := testutil.NewApp(t)
	client := testutil.NewClient(t, app)
	admin := testutil.Superuser(t, app)
	testutil.StubAI(t, app, `{"category":"hotel_reservation","hotels":[{
	  "name":"Hotel Rivoli","type":"hotel","address":"Paris",
	  "check_in_date":"2 June 2026","check_out_date":"2026-06-05T11:00:00"}],
	  "flights":[{"flight_number":"AF007"}]}`)
	user := testutil.CreateUser(t, app, "traveller@example.com")
	testutil.CreateTrip(t, app, user, map[string]any{
		"startDate": "2026-06-01 00:00:00.000Z",
		"endDate":   "2026-06-30 00:00:00.000Z",
	})

	assertNothingWritten := watchWrites(t, app)
	// Pasted as HTML, so there is no From header: the user is chosen.
	response := client.Request(http.MethodPost, dryRunURL,
		dryRunBody(t, "<html><body><p>Your stay at Hotel Rivoli</p></body></html>", "traveller@example.com"), admin)
	body := testutil.Body(t, response)
	if response.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", response.Code, body)
	}
	assertNothingWritten()

	result := decodeDryRun(t, body)
	if result.Email.Format != "html" || result.User.Source != "chosen" || !result.User.Found {
		t.Errorf("email = %+v, user = %+v", result.Email, result.User)
	}
	if !strings.Contains(result.ModelInput, "Your stay at Hotel Rivoli") || strings.Contains(result.ModelInput, "<p>") {
		t.Errorf("the HTML was not turned into text for the model: %q", result.ModelInput)
	}
	if len(result.Bookings) != 1 {
		t.Fatalf("bookings = %+v", result.Bookings)
	}
	lodging := result.Bookings[0]
	if lodging.WouldSave || lodging.Trip.Found {
		t.Errorf("a stay with an unreadable check-in would be saved: %+v", lodging.Trip)
	}
	if lodging.Timestamps[0].Flag != "unparseable" || lodging.Timestamps[0].Stored != "" {
		t.Errorf("check-in trace = %+v", lodging.Timestamps[0])
	}
	if lodging.Timestamps[1].Stored != "2026-06-05 11:00:00.000Z" || lodging.Timestamps[1].Offset != "" {
		t.Errorf("check-out trace = %+v", lodging.Timestamps[1])
	}
	if !strings.Contains(lodging.Trip.Reason, "could not be read") {
		t.Errorf("reason = %q", lodging.Trip.Reason)
	}
	if !strings.Contains(strings.Join(result.Notes, "\n"), "also listed 1 flights") {
		t.Errorf("notes = %v, want the ignored flight pointed out", result.Notes)
	}
}

func TestDryRunAssistantEmailForAnUnknownSender(t *testing.T) {
	app := testutil.NewApp(t)
	client := testutil.NewClient(t, app)
	admin := testutil.Superuser(t, app)
	testutil.StubAI(t, app, `{"category":"unknown"}`)

	assertNothingWritten := watchWrites(t, app)
	response := client.Request(http.MethodPost, dryRunURL, dryRunBody(t, flightEml, ""), admin)
	body := testutil.Body(t, response)
	if response.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", response.Code, body)
	}
	assertNothingWritten()

	result := decodeDryRun(t, body)
	if result.User.Found || result.Classification.IsBooking || len(result.Bookings) != 0 {
		t.Errorf("user = %+v, classification = %+v, bookings = %d", result.User, result.Classification, len(result.Bookings))
	}
	notes := strings.Join(result.Notes, "\n")
	if !strings.Contains(notes, "No Surmai user has the address traveller@example.com") {
		t.Errorf("notes = %v", result.Notes)
	}
}

func TestDryRunAssistantEmailWithAnAnswerThatIsNotJSON(t *testing.T) {
	app := testutil.NewApp(t)
	client := testutil.NewClient(t, app)
	admin := testutil.Superuser(t, app)
	testutil.StubAI(t, app, "Sorry, I cannot help with that.")

	response := client.Request(http.MethodPost, dryRunURL, dryRunBody(t, "Flight AF007", ""), admin)
	body := testutil.Body(t, response)
	if response.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", response.Code, body)
	}

	result := decodeDryRun(t, body)
	if result.Email.Format != "text" || result.User.Source != "none" {
		t.Errorf("email = %+v, user = %+v", result.Email, result.User)
	}
	if result.RawResponse != "Sorry, I cannot help with that." || result.ParseError == "" {
		t.Errorf("rawResponse = %q, parseError = %q", result.RawResponse, result.ParseError)
	}
}

func TestDryRunAssistantEmailWhenTheModelCannotBeReached(t *testing.T) {
	app := testutil.NewApp(t)
	client := testutil.NewClient(t, app)
	admin := testutil.Superuser(t, app)
	testutil.SetSetting(t, app, "openai_endpoint_config", map[string]any{
		"enabled": true, "endpoint": "http://127.0.0.1:1", "model": "m",
	})

	response := client.Request(http.MethodPost, dryRunURL, dryRunBody(t, "Flight AF007", ""), admin)
	if response.Code != http.StatusBadGateway {
		t.Errorf("status = %d, want 502", response.Code)
	}
}
