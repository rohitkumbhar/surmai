package notices

import (
	"backend/settings"
	"backend/webpush"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	devicesCollection = "push_devices"
	identityKey       = "push_identity"

	// more devices than a person has; the one used longest ago makes room
	maxDevices = 20

	// how long the push service keeps a notice for a device that is off
	keepFor = 3 * 24 * time.Hour

	// where a notice without a link of its own opens
	notificationsPage = "/profile#notifications"

	// the push services' stand-in for a contact address, which has to be https
	defaultContact = "https://surmai.app"
)

// retryAfter are the waits before a send is tried again when the push service
// could not take it. Tests shorten them.
var retryAfter = []time.Duration{5 * time.Second, time.Minute}

// sending limits how many messages are on their way at once: an announcement
// goes to every device of every user.
var sending = make(chan struct{}, 4)

// message is what a device gets. Its service worker words it in the user's
// language from the kind and the data, or shows the title and body as they are.
type message struct {
	Id    string         `json:"id,omitempty"`
	Kind  string         `json:"kind"`
	Lang  string         `json:"lang,omitempty"`
	Title string         `json:"title"`
	Body  string         `json:"body,omitempty"`
	Data  map[string]any `json:"data,omitempty"`
	Url   string         `json:"url"`
	// Tag replaces a notification with the same tag that still shows
	Tag string `json:"tag"`
	// Clock is "12" or "24" when the user chose how times are shown
	Clock string `json:"clock,omitempty"`
}

// shorten keeps a message within what push services take.
func shorten(text string, limit int) string {
	runes := []rune(strings.TrimSpace(text))
	if len(runes) <= limit {
		return string(runes)
	}
	return strings.TrimSpace(string(runes[:limit-1])) + "…"
}

func messageFor(notice, user *core.Record) message {
	body := notice.GetString("text")
	if body == "" {
		body = notice.GetString("message")
	}
	data := map[string]any{}
	_ = notice.UnmarshalJSONField("data", &data)
	delete(data, EmailSubject)
	for name, value := range data {
		if text, ok := value.(string); ok {
			data[name] = shorten(text, 100)
		}
	}
	link := notice.GetString("link")
	if link == "" {
		link = notificationsPage
	}
	tag := notice.GetString("key")
	if tag == "" {
		tag = notice.Id
	}
	clock := user.GetString("timeFormat")
	if clock != "12" && clock != "24" {
		clock = ""
	}
	return message{
		Id:    notice.Id,
		Kind:  notice.GetString("kind"),
		Lang:  user.GetString("preferredLanguage"),
		Title: shorten(notice.GetString("subject"), 120),
		Body:  shorten(body, 300),
		Data:  data,
		Url:   link,
		Tag:   tag,
		Clock: clock,
	}
}

// topicOf names a notice to the push service, which gets to see it, in a way
// that says nothing about it.
func topicOf(tag string) string {
	sum := sha256.Sum256([]byte(tag))
	return base64.RawURLEncoding.EncodeToString(sum[:])[:32]
}

// Reaches reports whether a notice of this kind would go to a device of the
// user.
func Reaches(app core.App, userId, kind string) bool {
	if !settings.FetchPushSettings(app).Enabled {
		return false
	}
	devices, err := devicesOf(app, userId)
	return err == nil && slices.ContainsFunc(devices, func(device *core.Record) bool {
		return !slices.Contains(mutedOf(device), groups[kind])
	})
}

// push sends a saved notice to the devices of its user that want its kind.
func push(app core.App, notice *core.Record) {
	user, err := app.FindRecordById("users", notice.GetString("userId"))
	if err != nil {
		return
	}
	devices, err := devicesOf(app, user.Id)
	if err != nil {
		app.Logger().Error("Could not read the devices of a user", "user", user.Id, "error", err)
		return
	}

	ttl := keepFor
	if expiry := notice.GetDateTime("expiry"); !expiry.IsZero() {
		ttl = min(ttl, time.Until(expiry.Time()))
	}
	if ttl <= 0 {
		return
	}

	var wait sync.WaitGroup
	for _, device := range devices {
		if slices.Contains(mutedOf(device), groups[notice.GetString("kind")]) {
			continue
		}
		wait.Go(func() { deliver(app, device, messageFor(notice, user), ttl) })
	}
	wait.Wait()
}

// deliver sends to one device, trying again when the push service is busy. A
// device that no longer takes messages is forgotten.
func deliver(app core.App, device *core.Record, content message, ttl time.Duration) {
	for attempt := 0; ; attempt++ {
		sending <- struct{}{}
		err := sendTo(app, device, content, ttl)
		<-sending

		if err == nil {
			return
		}
		if errors.Is(err, webpush.ErrGone) {
			if err := forget(app, device); err != nil {
				app.Logger().Error("Could not forget a device", "device", device.Id, "error", err)
			}
			return
		}
		if !webpush.Temporary(err) || attempt >= len(retryAfter) {
			app.Logger().Warn("Could not send a notification to a device", "device", device.Id, "error", err)
			return
		}
		time.Sleep(retryAfter[attempt])
		if _, err := app.FindRecordById(collectionName, content.Id); err != nil {
			return // Newer news took its place, or it was removed
		}
	}
}

func sendTo(app core.App, device *core.Record, content message, ttl time.Duration) error {
	identity, err := Identity(app)
	if err != nil {
		return err
	}
	encoded, err := json.Marshal(content)
	if err != nil {
		return err
	}
	sender := webpush.Sender{
		Identity: *identity,
		Contact:  contact(app),
		Extra:    settings.FetchPushSettings(app).ExtraServices,
	}
	return sender.Send(context.Background(), webpush.Subscription{
		Endpoint: device.GetString("endpoint"),
		Keys:     webpush.Keys{P256dh: device.GetString("p256dh"), Auth: device.GetString("auth")},
	}, webpush.Message{
		Content: encoded,
		TTL:     ttl,
		Topic:   topicOf(content.Tag),
		Urgent:  groups[content.Kind] == GroupFlights,
	})
}

// contact is this server's own address. It is not a person's: the push
// services would get to know it.
func contact(app core.App) string {
	if address := app.Settings().Meta.AppURL; strings.HasPrefix(address, "https://") {
		return address
	}
	return defaultContact
}

var identityLock sync.Mutex

// Identity returns the key pair this server signs with, making it the first
// time. Every subscription is tied to it, so it is kept in the database, where
// a backup has it too.
func Identity(app core.App) (*webpush.Identity, error) {
	identityLock.Lock()
	defer identityLock.Unlock()

	if record, err := app.FindRecordById("surmai_settings", identityKey); err == nil {
		identity := &webpush.Identity{}
		if err := json.Unmarshal([]byte(record.GetString("value")), identity); err != nil {
			return nil, err
		}
		return identity, nil
	}

	identity, err := webpush.NewIdentity()
	if err != nil {
		return nil, err
	}
	collection, err := app.FindCollectionByNameOrId("surmai_settings")
	if err != nil {
		return nil, err
	}
	record := core.NewRecord(collection)
	record.Set("id", identityKey)
	record.Set("value", identity)
	if err := app.Save(record); err != nil {
		return nil, err
	}
	return identity, nil
}

// Device is a browser a user turned notifications on in, as they see it.
type Device struct {
	Endpoint string   `json:"endpoint"`
	Label    string   `json:"label"`
	Muted    []string `json:"muted"`
}

func deviceFrom(record *core.Record) Device {
	return Device{Endpoint: record.GetString("endpoint"), Label: record.GetString("label"), Muted: mutedOf(record)}
}

func mutedOf(device *core.Record) []string {
	muted := []string{}
	_ = device.UnmarshalJSONField("muted", &muted)
	return muted
}

func devicesOf(app core.App, userId string) ([]*core.Record, error) {
	return app.FindRecordsByFilter(devicesCollection, "user = {:user}", "-updated", 0, 0, dbx.Params{"user": userId})
}

// Devices lists the devices a user turned notifications on for.
func Devices(app core.App, userId string) ([]Device, error) {
	records, err := devicesOf(app, userId)
	if err != nil {
		return nil, err
	}
	devices := make([]Device, 0, len(records))
	for _, record := range records {
		devices = append(devices, deviceFrom(record))
	}
	return devices, nil
}

// ErrInvalidDevice is for a registration the browser cannot have made.
var ErrInvalidDevice = errors.New("this device cannot be registered")

// Register turns notifications on for a device, or changes what it gets. A
// browser someone else had them on in now belongs to this user: whoever is
// signed in last gets theirs, and never the other's.
func Register(app core.App, userId string, subscription webpush.Subscription, label string, muted []string) (*Device, error) {
	if len(subscription.Endpoint) > 2000 {
		return nil, ErrInvalidDevice
	}
	if _, err := webpush.CheckEndpoint(subscription.Endpoint, settings.FetchPushSettings(app).ExtraServices); err != nil {
		return nil, errors.Join(ErrInvalidDevice, err)
	}
	if err := subscription.Keys.Valid(); err != nil {
		return nil, errors.Join(ErrInvalidDevice, err)
	}
	known := []string{}
	for _, group := range []string{GroupAnnouncements, GroupInvitations, GroupImports, GroupFlights} {
		if slices.Contains(muted, group) {
			known = append(known, group)
		}
	}

	var device Device
	err := app.RunInTransaction(func(txApp core.App) error {
		record, err := txApp.FindFirstRecordByData(devicesCollection, "endpoint", subscription.Endpoint)
		if err != nil {
			collection, err := txApp.FindCollectionByNameOrId(devicesCollection)
			if err != nil {
				return err
			}
			record = core.NewRecord(collection)
			record.Set("endpoint", subscription.Endpoint)
		}
		record.Set("user", userId)
		record.Set("p256dh", subscription.Keys.P256dh)
		record.Set("auth", subscription.Keys.Auth)
		record.Set("label", shorten(label, 100))
		record.Set("muted", known)
		if err := txApp.Save(record); err != nil {
			return err
		}
		device = deviceFrom(record)

		all, err := devicesOf(txApp, userId)
		if err != nil {
			return err
		}
		for index, other := range all {
			if index >= maxDevices && other.Id != record.Id {
				if err := txApp.Delete(other); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &device, nil
}

func findDevice(app core.App, userId, endpoint string) (*core.Record, error) {
	return app.FindFirstRecordByFilter(devicesCollection, "user = {:user} && endpoint = {:endpoint}",
		dbx.Params{"user": userId, "endpoint": endpoint})
}

// Unregister turns notifications off for a device of the user.
func Unregister(app core.App, userId, endpoint string) error {
	record, err := findDevice(app, userId, endpoint)
	if err != nil {
		return nil // off already
	}
	return app.Delete(record)
}

func forget(app core.App, device *core.Record) error { return app.Delete(device) }

// ErrNoDevice means the device is not registered, or not to this user.
var ErrNoDevice = errors.New("notifications are not on for this device")

// SendTest sends a message to a device of the user and tells how that went,
// for them to see whether notifications arrive.
func SendTest(app core.App, user *core.Record, endpoint string) error {
	record, err := findDevice(app, user.Id, endpoint)
	if err != nil {
		return ErrNoDevice
	}
	err = sendTo(app, record, message{
		Kind:  "test",
		Lang:  user.GetString("preferredLanguage"),
		Title: "Notifications are on",
		Body:  "This is what a notification from Surmai looks like.",
		Url:   notificationsPage,
		Tag:   "test",
	}, time.Minute)
	if errors.Is(err, webpush.ErrGone) {
		_ = forget(app, record)
		return ErrNoDevice
	}
	return err
}
