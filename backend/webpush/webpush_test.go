package webpush

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func mustDecode(t testing.TB, value string) []byte {
	t.Helper()
	decoded, err := decode(value)
	if err != nil {
		t.Fatal(err)
	}
	return decoded
}

// The example worked out in RFC 8291, appendix A.
func TestEncryptMatchesTheStandard(t *testing.T) {
	private, err := ecdh.P256().NewPrivateKey(mustDecode(t, "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"))
	if err != nil {
		t.Fatal(err)
	}
	keys := Keys{
		P256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
		Auth:   "BTBZMqHH6r4Tts7J_aSIgg",
	}
	got, err := encryptWith([]byte("When I grow up, I want to be a watermelon"), keys, private, mustDecode(t, "DGv6ra1nlYgDCS1FRnbzlw"))
	if err != nil {
		t.Fatal(err)
	}
	want := "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
		"mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
		"pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
	if encode(got) != want {
		t.Errorf("got  %s\nwant %s", encode(got), want)
	}
}

type browser struct {
	private *ecdh.PrivateKey
	secret  []byte
}

func newBrowser(t testing.TB) browser {
	t.Helper()
	private, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	secret := make([]byte, 16)
	_, _ = rand.Read(secret)
	return browser{private, secret}
}

func (b browser) keys() Keys {
	return Keys{P256dh: encode(b.private.PublicKey().Bytes()), Auth: encode(b.secret)}
}

// decrypt does what the browser does with a message.
func (b browser) decrypt(t testing.TB, body []byte) string {
	t.Helper()
	salt, public := body[:16], body[21:86]
	server, err := ecdh.P256().NewPublicKey(public)
	if err != nil {
		t.Fatal(err)
	}
	shared, _ := b.private.ECDH(server)
	input, _ := hkdf.Key(sha256.New, shared, b.secret, "WebPush: info\x00"+string(b.private.PublicKey().Bytes())+string(public), 32)
	key, _ := hkdf.Key(sha256.New, input, salt, "Content-Encoding: aes128gcm\x00", 16)
	nonce, _ := hkdf.Key(sha256.New, input, salt, "Content-Encoding: nonce\x00", 12)
	block, _ := aes.NewCipher(key)
	gcm, _ := cipher.NewGCM(block)
	plain, err := gcm.Open(nil, nonce, body[86:], nil)
	if err != nil {
		t.Fatal(err)
	}
	return string(plain[:len(plain)-1])
}

func TestSend(t *testing.T) {
	identity, err := NewIdentity()
	if err != nil {
		t.Fatal(err)
	}
	receiver := newBrowser(t)
	status := http.StatusCreated
	var received *http.Request
	var body []byte
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		received = r
		body, _ = io.ReadAll(r.Body)
		if status == http.StatusFound {
			w.Header().Set("Location", "http://127.0.0.1:1/internal")
		}
		w.WriteHeader(status)
		_, _ = io.WriteString(w, "because")
	}))
	defer service.Close()

	sender := Sender{Identity: *identity, Contact: "https://trips.example.com", Extra: []string{service.URL}}
	to := Subscription{Endpoint: service.URL + "/send/abc", Keys: receiver.keys()}
	if err := sender.Send(context.Background(), to, Message{Content: []byte(`{"title":"Hello"}`), TTL: 90 * time.Minute, Topic: "flight-1", Urgent: true}); err != nil {
		t.Fatal(err)
	}
	if got := receiver.decrypt(t, body); got != `{"title":"Hello"}` {
		t.Errorf("the browser reads %q", got)
	}
	if received.Header.Get("TTL") != "5400" || received.Header.Get("Content-Encoding") != "aes128gcm" {
		t.Errorf("headers = %v", received.Header)
	}
	if received.Header.Get("Topic") != "flight-1" || received.Header.Get("Urgency") != "high" {
		t.Errorf("headers = %v", received.Header)
	}

	// The signature is this server's, for this push service, and not for long
	token, public, _ := strings.Cut(strings.TrimPrefix(received.Header.Get("Authorization"), "vapid t="), ", k=")
	parts := strings.Split(token, ".")
	if len(parts) != 3 || public != identity.PublicKey {
		t.Fatalf("authorization = %q", received.Header.Get("Authorization"))
	}
	key, err := ecdsa.ParseUncompressedPublicKey(elliptic.P256(), mustDecode(t, public))
	if err != nil {
		t.Fatal(err)
	}
	digest := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	signature := mustDecode(t, parts[2])
	if !ecdsa.Verify(key, digest[:], new(big.Int).SetBytes(signature[:32]), new(big.Int).SetBytes(signature[32:])) {
		t.Error("the signature does not verify")
	}
	var claims struct {
		Aud, Sub string
		Exp      int64
	}
	_ = json.Unmarshal(mustDecode(t, parts[1]), &claims)
	if left := time.Until(time.Unix(claims.Exp, 0)); claims.Aud != service.URL || claims.Sub != "https://trips.example.com" ||
		left < time.Hour || left > 24*time.Hour {
		t.Errorf("claims = %+v", claims)
	}

	for code, check := range map[int]func(error) bool{
		http.StatusGone:                func(err error) bool { return errors.Is(err, ErrGone) },
		http.StatusNotFound:            func(err error) bool { return errors.Is(err, ErrGone) },
		http.StatusForbidden:           func(err error) bool { return !Temporary(err) && strings.Contains(err.Error(), "because") },
		http.StatusTooManyRequests:     Temporary,
		http.StatusInternalServerError: Temporary,
		http.StatusFound:               func(err error) bool { return !Temporary(err) && strings.Contains(err.Error(), "302") },
	} {
		status = code
		if err := sender.Send(context.Background(), to, Message{Content: []byte("x"), TTL: time.Minute}); err == nil || !check(err) {
			t.Errorf("a %d gives %v", code, err)
		}
	}

	status = http.StatusCreated
	if err := sender.Send(context.Background(), to, Message{Content: []byte("x"), TTL: time.Minute}); err != nil ||
		len(received.Header.Values("Topic"))+len(received.Header.Values("Urgency")) != 0 {
		t.Errorf("without a topic: %v, headers = %v", err, received.Header)
	}

	service.Close()
	err = sender.Send(context.Background(), to, Message{Content: []byte("x"), TTL: time.Minute})
	if !Temporary(err) || strings.Contains(err.Error(), "/send/abc") {
		t.Errorf("without a push service: %v", err)
	}
	if err := sender.Send(context.Background(), to, Message{Content: make([]byte, MaxPayload+1), TTL: time.Minute}); err == nil {
		t.Error("a message that is too long was sent")
	}
}

func TestCheckEndpoint(t *testing.T) {
	extra := []string{"https://push.example.org/", "http://localhost:8099"}
	for _, endpoint := range []string{
		"https://fcm.googleapis.com/fcm/send/abc:def",
		"https://updates.push.services.mozilla.com/wpush/v2/abc",
		"https://web.push.apple.com/QAbc",
		"https://wns2-par02p.notify.windows.com/w/?token=abc",
		"https://push.example.org/abc",
		"http://localhost:8099/push/abc",
	} {
		if _, err := CheckEndpoint(endpoint, extra); err != nil {
			t.Errorf("%s: %v", endpoint, err)
		}
	}
	for _, endpoint := range []string{
		"", "nonsense", "https://", "file:///etc/passwd",
		"http://fcm.googleapis.com/fcm/send/abc",
		"https://127.0.0.1/", "https://localhost:8090/api/", "http://169.254.169.254/latest/meta-data/",
		"https://fcm.googleapis.com.evil.example/x", "https://evil-push.apple.com.example/x",
		"https://evilpush.apple.com/x", "https://fcm.googleapis.com@127.0.0.1/x", "https://fcm.googleapis.com:8443/x",
		"https://user:secret@fcm.googleapis.com/x", "https://push.example.org:8443/abc", "http://push.example.org/abc",
		"http://localhost:8090/api/",
	} {
		if parsed, err := CheckEndpoint(endpoint, extra); !errors.Is(err, ErrUnknownService) {
			t.Errorf("%s is allowed, as %v", endpoint, parsed)
		}
	}
	if _, err := CheckEndpoint("http://localhost:8099/push/abc", nil); err == nil {
		t.Error("an address is allowed that the administrator did not allow")
	}
}

func TestKeysAreChecked(t *testing.T) {
	good := newBrowser(t).keys()
	if err := good.Valid(); err != nil {
		t.Error(err)
	}
	padded := Keys{P256dh: good.P256dh + "=", Auth: good.Auth + "=="}
	if err := padded.Valid(); err != nil {
		t.Errorf("padded: %v", err)
	}
	for name, keys := range map[string]Keys{
		"nothing":      {},
		"not a point":  {P256dh: encode(make([]byte, 65)), Auth: good.Auth},
		"short secret": {P256dh: good.P256dh, Auth: "YWJj"},
		"not base64":   {P256dh: "!!!", Auth: good.Auth},
	} {
		if keys.Valid() == nil {
			t.Errorf("%s is taken as valid", name)
		}
	}
}
