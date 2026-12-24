package notices_test

import (
	"backend/notices"
	"backend/testutil"
	"backend/webpush"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

func TestMain(m *testing.M) {
	notices.SetRetryAfter(time.Millisecond, time.Millisecond)
	testutil.Main(m)
}

// phone is a browser with notifications on, and its maker's push service.
type phone struct {
	t       testing.TB
	private *ecdh.PrivateKey
	secret  []byte
	service *httptest.Server

	lock     sync.Mutex
	answers  []int
	requests int
	messages chan map[string]any
}

func newPhone(t testing.TB) *phone {
	t.Helper()
	private, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	p := &phone{t: t, private: private, secret: make([]byte, 16), messages: make(chan map[string]any, 100)}
	_, _ = rand.Read(p.secret)
	p.service = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		p.lock.Lock()
		p.requests++
		status := http.StatusCreated
		if len(p.answers) > 0 {
			status, p.answers = p.answers[0], p.answers[1:]
		}
		p.lock.Unlock()
		if status == http.StatusCreated {
			p.messages <- p.read(body)
		}
		w.WriteHeader(status)
	}))
	t.Cleanup(p.service.Close)
	return p
}

func (p *phone) subscription() webpush.Subscription {
	encode := base64.RawURLEncoding.EncodeToString
	return webpush.Subscription{
		Endpoint: p.service.URL + "/send/1",
		Keys:     webpush.Keys{P256dh: encode(p.private.PublicKey().Bytes()), Auth: encode(p.secret)},
	}
}

func (p *phone) read(body []byte) map[string]any {
	server, err := ecdh.P256().NewPublicKey(body[21:86])
	if err != nil {
		p.t.Error(err)
		return nil
	}
	shared, _ := p.private.ECDH(server)
	input, _ := hkdf.Key(sha256.New, shared, p.secret, "WebPush: info\x00"+string(p.private.PublicKey().Bytes())+string(body[21:86]), 32)
	key, _ := hkdf.Key(sha256.New, input, body[:16], "Content-Encoding: aes128gcm\x00", 16)
	nonce, _ := hkdf.Key(sha256.New, input, body[:16], "Content-Encoding: nonce\x00", 12)
	block, _ := aes.NewCipher(key)
	gcm, _ := cipher.NewGCM(block)
	plain, err := gcm.Open(nil, nonce, body[86:], nil)
	if err != nil {
		p.t.Error(err)
		return nil
	}
	message := map[string]any{"raw": string(plain[:len(plain)-1])}
	_ = json.Unmarshal(plain[:len(plain)-1], &message)
	return message
}

func (p *phone) next() map[string]any {
	p.t.Helper()
	select {
	case message := <-p.messages:
		return message
	case <-time.After(5 * time.Second):
		p.t.Fatal("nothing arrived")
		return nil
	}
}

func (p *phone) quiet() {
	p.t.Helper()
	select {
	case message := <-p.messages:
		p.t.Errorf("a message arrived that should not have: %v", message)
	case <-time.After(150 * time.Millisecond):
	}
}

func setPush(t testing.TB, app core.App, enabled bool, phones ...*phone) {
	t.Helper()
	services := []string{}
	for _, p := range phones {
		services = append(services, p.service.URL)
	}
	testutil.SetSetting(t, app, "push_notifications", map[string]any{"enabled": enabled, "extraServices": services})
}

func register(t testing.TB, app *tests.TestApp, user *core.Record, p *phone, muted ...string) *httptest.ResponseRecorder {
	t.Helper()
	subscription := p.subscription()
	body, _ := json.Marshal(map[string]any{
		"endpoint": subscription.Endpoint, "keys": subscription.Keys, "label": "Firefox on Linux", "muted": muted,
	})
	return testutil.NewClient(t, app).Request(http.MethodPost, "/api/surmai/push/devices", string(body), user)
}

func devices(t testing.TB, app core.App) int64 {
	t.Helper()
	count, err := app.CountRecords("push_devices")
	if err != nil {
		t.Fatal(err)
	}
	return count
}

func eventually(t testing.TB, what string, check func() bool) {
	t.Helper()
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(5 * time.Millisecond) {
		if check() {
			return
		}
	}
	t.Errorf("%s did not happen", what)
}

func imported(key string) notices.Notice {
	return notices.Notice{
		Kind: notices.BookingsImported, Subject: "2 bookings added to Lisbon", Text: "From an email you sent to Surmai.",
		Data: map[string]any{"count": 2, "trip": "Lisbon", notices.EmailSubject: "Your code is HX7-SECRET"},
		Link: "/trips/abc", Key: key,
	}
}

func TestANoticeReachesThePhone(t *testing.T) {
	app := testutil.NewApp(t)
	ada, bea := testutil.CreateUser(t, app, "ada@example.com"), testutil.CreateUser(t, app, "bea@example.com")
	ada.Set("preferredLanguage", "de-DE")
	if err := app.Save(ada); err != nil {
		t.Fatal(err)
	}
	p, other := newPhone(t), newPhone(t)
	setPush(t, app, true, p, other)
	if got := register(t, app, ada, p); got.Code != http.StatusOK {
		t.Fatalf("registering: %d %s", got.Code, got.Body)
	}
	register(t, app, bea, other)

	notices.Tell(app, ada.Id, imported("once"))
	message := p.next()
	want := map[string]any{"kind": "bookings_imported", "lang": "de-DE", "title": "2 bookings added to Lisbon",
		"body": "From an email you sent to Surmai.", "url": "/trips/abc"}
	for name, value := range want {
		if message[name] != value {
			t.Errorf("%s = %v, want %v", name, message[name], value)
		}
	}
	if data, _ := message["data"].(map[string]any); data["trip"] != "Lisbon" || data["count"] != 2.0 {
		t.Errorf("data = %v", message["data"])
	}
	if strings.Contains(message["raw"].(string), "SECRET") {
		t.Errorf("the subject of the email left the server: %s", message["raw"])
	}
	other.quiet()

	// The same thing is said once
	notices.Tell(app, ada.Id, imported("once"))
	p.quiet()
	if count, _ := app.CountRecords("notifications"); count != 1 {
		t.Errorf("there are %d notifications, want 1", count)
	}

	// An announcement has no words of its own, so its text goes along
	testutil.CreateRecord(t, app, "announcements", map[string]any{"subject": "Maintenance", "message": strings.Repeat("Tonight. ", 200), "sender": "Admin"})
	for _, each := range []*phone{p, other} {
		message := each.next()
		if message["kind"] != "announcement" || message["title"] != "Maintenance" || message["url"] != "/profile#notifications" ||
			len([]rune(message["body"].(string))) > 300 {
			t.Errorf("announcement = %v", message)
		}
	}
}

func TestNewerNewsTakesThePlaceOfOld(t *testing.T) {
	app := testutil.NewApp(t)
	ada := testutil.CreateUser(t, app, "ada@example.com")
	ada.Set("timeFormat", "24")
	if err := app.Save(ada); err != nil {
		t.Fatal(err)
	}
	p := newPhone(t)
	setPush(t, app, true, p)
	register(t, app, ada, p)
	if !notices.Reaches(app, ada.Id, notices.FlightGate) {
		t.Error("the phone is not reached")
	}

	gate := func(name string) notices.Notice {
		return notices.Notice{Kind: notices.FlightGate, Subject: "Gate " + name, Key: "flight-1", Replace: true,
			Data: map[string]any{"gate": name, notices.Parts: []string{"leaves", "terminal"}}}
	}
	notices.Tell(app, ada.Id, gate("B1"))
	first := p.next()
	notices.Settle(app, ada.Id, "flight-1")
	notices.Tell(app, ada.Id, gate("C2"))
	second := p.next()
	if second["title"] != "Gate C2" || second["tag"] != first["tag"] || second["clock"] != "24" {
		t.Errorf("messages = %v, %v", first, second)
	}
	if data, _ := second["data"].(map[string]any); fmt.Sprint(data["parts"]) != "[leaves terminal]" {
		t.Errorf("data = %v", second["data"])
	}
	left, err := app.FindAllRecords("notifications")
	if err != nil || len(left) != 1 || left[0].GetString("subject") != "Gate C2" || left[0].GetBool("read") {
		t.Errorf("%d notifications are left, the first %v (%v)", len(left), left, err)
	}

	// What was replaced while the push service was busy is not sent after it
	notices.SetRetryAfter(300*time.Millisecond, time.Millisecond)
	defer notices.SetRetryAfter(time.Millisecond, time.Millisecond)
	p.lock.Lock()
	p.answers = []int{http.StatusServiceUnavailable}
	p.requests = 0
	p.lock.Unlock()
	notices.Tell(app, ada.Id, gate("D3"))
	eventually(t, "the first attempt", func() bool {
		p.lock.Lock()
		defer p.lock.Unlock()
		return p.requests == 1
	})
	notices.Tell(app, ada.Id, gate("E4"))
	if message := p.next(); message["title"] != "Gate E4" {
		t.Errorf("message = %v", message)
	}
	time.Sleep(300 * time.Millisecond)
	p.quiet()

	register(t, app, ada, p, notices.GroupFlights)
	if notices.Reaches(app, ada.Id, notices.FlightGate) || !notices.Reaches(app, ada.Id, notices.Invitation) {
		t.Error("the phone's choice does not count")
	}
}

func TestNothingIsSentUnlessTurnedOn(t *testing.T) {
	app := testutil.NewApp(t)
	ada := testutil.CreateUser(t, app, "ada@example.com")
	p := newPhone(t)
	client := testutil.NewClient(t, app)

	setPush(t, app, false, p)
	if got := register(t, app, ada, p); got.Code != http.StatusForbidden {
		t.Errorf("registering while it is off: %d", got.Code)
	}
	state := client.Request(http.MethodGet, "/api/surmai/push", "", ada)
	if body := testutil.Body(t, state); !strings.Contains(body, `"enabled":false`) || !strings.Contains(body, `"publicKey":""`) {
		t.Errorf("state = %s", body)
	}

	setPush(t, app, true, p)
	register(t, app, ada, p)
	setPush(t, app, false, p)
	notices.Tell(app, ada.Id, imported(""))
	p.quiet()
	if count, _ := app.CountRecords("notifications"); count != 1 {
		t.Error("the bell should have it all the same")
	}

	// Muted for this device
	setPush(t, app, true, p)
	register(t, app, ada, p, notices.GroupImports, "nonsense")
	notices.Tell(app, ada.Id, imported(""))
	p.quiet()
	notices.Tell(app, ada.Id, notices.Notice{Kind: notices.Invitation, Subject: "An invitation"})
	if message := p.next(); message["title"] != "An invitation" {
		t.Errorf("message = %v", message)
	}

	// No longer of use
	past, _ := types.ParseDateTime(time.Now().Add(-time.Minute))
	notices.Tell(app, ada.Id, notices.Notice{Kind: notices.Invitation, Subject: "Too late", Expiry: past})
	p.quiet()
}

func TestADeviceBelongsToWhoeverIsSignedIn(t *testing.T) {
	app := testutil.NewApp(t)
	ada, bea := testutil.CreateUser(t, app, "ada@example.com"), testutil.CreateUser(t, app, "bea@example.com")
	p := newPhone(t)
	setPush(t, app, true, p)
	client := testutil.NewClient(t, app)
	register(t, app, ada, p, notices.GroupImports)
	remove := func(user *core.Record) {
		body, _ := json.Marshal(map[string]string{"endpoint": p.subscription().Endpoint})
		if got := client.Request(http.MethodPost, "/api/surmai/push/devices/remove", string(body), user); got.Code != http.StatusNoContent {
			t.Fatalf("removing: %d", got.Code)
		}
	}

	// Someone else can neither see it, test it nor turn it off
	if body := testutil.Body(t, client.Request(http.MethodGet, "/api/surmai/push", "", bea)); strings.Contains(body, p.service.URL) {
		t.Errorf("Bea sees Ada's device: %s", body)
	}
	test := func(user *core.Record) int {
		body, _ := json.Marshal(map[string]string{"endpoint": p.subscription().Endpoint})
		return client.Request(http.MethodPost, "/api/surmai/push/test", string(body), user).Code
	}
	if got := test(bea); got != http.StatusNotFound {
		t.Errorf("Bea sending a test to Ada's device: %d", got)
	}
	remove(bea)
	if devices(t, app) != 1 {
		t.Fatal("Bea turned off Ada's device")
	}
	if got := test(ada); got != http.StatusNoContent || p.next()["kind"] != "test" {
		t.Errorf("a test for Ada: %d", got)
	}

	// Bea signs in on the same browser: from now on it is hers, with her choices
	register(t, app, bea, p)
	notices.Tell(app, ada.Id, notices.Notice{Kind: notices.Invitation, Subject: "For Ada"})
	p.quiet()
	notices.Tell(app, bea.Id, imported(""))
	p.next()

	remove(bea)
	if devices(t, app) != 0 {
		t.Error("the device is still registered")
	}
	remove(bea) // twice is fine

	// Whoever has the old password must not go on hearing
	register(t, app, bea, p)
	bea, _ = app.FindRecordById("users", bea.Id)
	bea.SetPassword("another-password-1")
	if err := app.Save(bea); err != nil {
		t.Fatal(err)
	}
	if devices(t, app) != 0 {
		t.Error("the device outlived the password")
	}
}

func TestPushServicesThatRefuse(t *testing.T) {
	app := testutil.NewApp(t)
	ada := testutil.CreateUser(t, app, "ada@example.com")
	p := newPhone(t)
	setPush(t, app, true, p)
	register(t, app, ada, p)

	// Busy, then fine
	p.answers = []int{http.StatusTooManyRequests, http.StatusServiceUnavailable}
	notices.Tell(app, ada.Id, imported(""))
	p.next()

	// Refused for good: not tried again, and the device stays
	p.lock.Lock()
	p.answers, p.requests = []int{http.StatusForbidden}, 0
	p.lock.Unlock()
	notices.Tell(app, ada.Id, imported(""))
	p.quiet()
	p.lock.Lock()
	requests := p.requests
	p.lock.Unlock()
	if requests != 1 || devices(t, app) != 1 {
		t.Errorf("%d requests, %d devices", requests, devices(t, app))
	}

	// The person turned notifications off in the browser
	p.lock.Lock()
	p.answers = []int{http.StatusGone}
	p.lock.Unlock()
	notices.Tell(app, ada.Id, imported(""))
	eventually(t, "forgetting the device", func() bool { return devices(t, app) == 0 })
}

func TestRegisteringIsChecked(t *testing.T) {
	app := testutil.NewApp(t)
	ada := testutil.CreateUser(t, app, "ada@example.com")
	p := newPhone(t)
	setPush(t, app, true)
	client := testutil.NewClient(t, app)

	// The address is not one the administrator allowed
	if got := register(t, app, ada, p); got.Code != http.StatusBadRequest {
		t.Errorf("an unknown push service: %d", got.Code)
	}
	if got := client.Request(http.MethodPost, "/api/surmai/push/devices",
		`{"endpoint":"https://web.push.apple.com/x","keys":{"p256dh":"abc","auth":"abc"}}`, ada); got.Code != http.StatusBadRequest {
		t.Errorf("keys that are none: %d", got.Code)
	}
	for _, path := range []string{"/devices", "/devices/remove", "/test"} {
		if got := client.Request(http.MethodPost, "/api/surmai/push"+path, `{}`, nil); got.Code != http.StatusUnauthorized {
			t.Errorf("%s without signing in: %d", path, got.Code)
		}
	}
	if got := client.Request(http.MethodGet, "/api/surmai/push", "", nil); got.Code != http.StatusUnauthorized {
		t.Errorf("the state without signing in: %d", got.Code)
	}

	keys := p.subscription().Keys
	for i := range 25 {
		if _, err := notices.Register(app, ada.Id, webpush.Subscription{Endpoint: fmt.Sprintf("https://web.push.apple.com/%d", i), Keys: keys}, "", nil); err != nil {
			t.Fatal(err)
		}
	}
	if got := devices(t, app); got != 20 {
		t.Errorf("Ada has %d devices, want at most 20", got)
	}
}

func TestTheServerKeepsItsIdentity(t *testing.T) {
	app := testutil.NewApp(t)
	first, err := notices.Identity(app)
	if err != nil {
		t.Fatal(err)
	}
	second, err := notices.Identity(app)
	if err != nil || *first != *second {
		t.Errorf("got another identity: %v", err)
	}
	// Browsers get the public half, and nobody the other
	setPush(t, app, true)
	ada := testutil.CreateUser(t, app, "ada@example.com")
	body := testutil.Body(t, testutil.NewClient(t, app).Request(http.MethodGet, "/api/surmai/push", "", ada))
	if !strings.Contains(body, first.PublicKey) || strings.Contains(body, first.PrivateKey) {
		t.Errorf("state = %s", body)
	}
}
