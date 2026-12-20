package email_test

import (
	"backend/assistant/email"
	"backend/testutil"
	"testing"
)

func TestParsePastedEmail(t *testing.T) {
	app := testutil.NewApp(t)

	eml := "From: Traveller <traveller@example.com>\n" +
		"To: trips@example.com, other@example.com\n" +
		"Cc: copy@example.com\n" +
		"Subject: =?utf-8?q?Caf=C3=A9_booking?=\n" +
		"Content-Type: text/html; charset=utf-8\n" +
		"\n" +
		"<p>Table for two</p>\n"
	pasted, err := email.ParsePastedEmail(app, "\n"+eml)
	if err != nil {
		t.Fatal(err)
	}
	if pasted.Format != email.PastedEml || pasted.Email.From != "traveller@example.com" || pasted.Email.Subject != "Café booking" {
		t.Errorf("pasted = %+v", pasted)
	}
	if pasted.Email.HTMLBody != "<p>Table for two</p>\n" || pasted.Email.TextBody != "" {
		t.Errorf("bodies = %q / %q", pasted.Email.TextBody, pasted.Email.HTMLBody)
	}
	if len(pasted.Recipients) != 3 || pasted.Recipients[2] != "copy@example.com" {
		t.Errorf("recipients = %v", pasted.Recipients)
	}

	for raw, format := range map[string]string{
		"<div>Your flight</div>":                      email.PastedHTML,
		"Your flight AF007 departs at 18:00":          email.PastedText,
		"Note: your flight AF007 departs at 18:00":    email.PastedText,
		"Booking reference: ABC\n\nThanks for flying": email.PastedText,
	} {
		pasted, err := email.ParsePastedEmail(app, raw)
		if err != nil {
			t.Fatal(err)
		}
		if pasted.Format != format {
			t.Errorf("%q read as %s, want %s", raw, pasted.Format, format)
		}
	}
}
