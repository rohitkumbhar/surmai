package webpush

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// Subscription is where to reach one browser.
type Subscription struct {
	Endpoint string `json:"endpoint"`
	Keys     Keys   `json:"keys"`
}

// The services browsers use: Google's for Chrome, Edge on Android, Samsung and
// others, Mozilla's, Apple's, and Microsoft's. An entry with a leading dot
// covers the hosts below it.
var services = []string{
	"fcm.googleapis.com", "jmt17.google.com",
	".push.services.mozilla.com",
	".push.apple.com",
	".notify.windows.com",
}

// ErrUnknownService is for an address that is not one of a known push service.
var ErrUnknownService = errors.New("this is not the address of a known push service")

// CheckEndpoint refuses any address but those of the known push services and
// the extra ones the administrator allowed, each given as an origin such as
// https://push.example.com. The address comes from the browser, and without
// this anyone signed in could make the server call an address of their choice,
// such as one on its own network.
func CheckEndpoint(endpoint string, extra []string) (*url.URL, error) {
	parsed, err := url.Parse(endpoint)
	if err != nil || parsed.Host == "" || parsed.User != nil || parsed.Fragment != "" {
		return nil, ErrUnknownService
	}
	for _, origin := range extra {
		if origin != "" && strings.EqualFold(parsed.Scheme+"://"+parsed.Host, strings.TrimRight(origin, "/")) {
			return parsed, nil
		}
	}
	if parsed.Scheme != "https" || (parsed.Port() != "" && parsed.Port() != "443") {
		return nil, ErrUnknownService
	}
	host := strings.ToLower(parsed.Hostname())
	for _, service := range services {
		if host == service || (strings.HasPrefix(service, ".") && strings.HasSuffix(host, service)) {
			return parsed, nil
		}
	}
	return nil, ErrUnknownService
}

// ErrGone means the browser no longer takes messages: the person turned
// notifications off, or removed the app.
var ErrGone = errors.New("the subscription has ended")

// StatusError is any other refusal of a push service.
type StatusError struct {
	Code int
	Body string
}

func (err StatusError) Error() string {
	return fmt.Sprintf("the push service answered %d: %s", err.Code, err.Body)
}

// Temporary reports whether sending again later may work.
func Temporary(err error) bool {
	var status StatusError
	if errors.As(err, &status) {
		return status.Code == http.StatusTooManyRequests || status.Code >= 500
	}
	return err != nil && !errors.Is(err, ErrGone) && !errors.Is(err, ErrUnknownService)
}

// Sender sends as one server.
type Sender struct {
	Identity Identity
	// Contact is an https or mailto address for the push services
	Contact string
	// Extra are origins allowed besides the known push services
	Extra []string
}

// Message is what to send, and how.
type Message struct {
	Content []byte
	// TTL is how long the push service keeps it for a browser it cannot reach
	TTL time.Duration
	// Topic replaces a message with the same topic that is still waiting. Up
	// to 32 letters, digits, dashes and underscores; empty replaces none.
	Topic string
	// Urgent asks to wake a sleeping phone for it. Others can wait until the
	// phone is next in use.
	Urgent bool
}

// Not to be redirected: the address it came from was checked, the next one was not.
var client = &http.Client{
	Timeout:       15 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

// Send gives a message to the push service of a browser.
func (sender Sender) Send(ctx context.Context, to Subscription, message Message) error {
	endpoint, err := CheckEndpoint(to.Endpoint, sender.Extra)
	if err != nil {
		return err
	}
	body, err := encrypt(message.Content, to.Keys)
	if err != nil {
		return err
	}
	authorization, err := sender.Identity.authorization(endpoint, sender.Contact, time.Now())
	if err != nil {
		return err
	}

	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint.String(), bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", authorization)
	request.Header.Set("Content-Encoding", "aes128gcm")
	request.Header.Set("Content-Type", "application/octet-stream")
	request.Header.Set("TTL", strconv.Itoa(int(message.TTL.Seconds())))
	if message.Topic != "" {
		request.Header.Set("Topic", message.Topic)
	}
	if message.Urgent {
		request.Header.Set("Urgency", "high")
	}

	response, err := client.Do(request)
	if err != nil {
		// The error would name the endpoint, which is all it takes to send to it
		var failure *url.Error
		if errors.As(err, &failure) {
			err = failure.Err
		}
		return fmt.Errorf("could not reach the push service %s: %w", endpoint.Host, err)
	}
	defer response.Body.Close()
	answer, _ := io.ReadAll(io.LimitReader(response.Body, 500))

	switch {
	case response.StatusCode >= 200 && response.StatusCode < 300:
		return nil
	case response.StatusCode == http.StatusNotFound || response.StatusCode == http.StatusGone:
		return ErrGone
	default:
		return StatusError{Code: response.StatusCode, Body: strings.TrimSpace(string(answer))}
	}
}
