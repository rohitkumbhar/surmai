package passports

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// The web app from before passports had their own list reads and writes one
// passport number, passportId, on a traveller profile, and keeps the passport's
// dates among the additional fields. A tab of it can stay open while the server
// is upgraded, and its saves must not lose what was typed. These hooks go
// when no such app can be left, a release after the one that added the list.
const legacyNumberField = "passportId"

// BindHooks keeps traveller profiles working for the older web app: a save
// with a passportId goes into the list of passports, and profiles are sent
// with the first passport's number as their passportId.
func BindHooks(app core.App) {
	app.OnRecordCreateRequest("traveller_profiles").BindFunc(acceptLegacy)
	app.OnRecordUpdateRequest("traveller_profiles").BindFunc(acceptLegacy)
	app.OnRecordEnrich("traveller_profiles").BindFunc(func(e *core.RecordEnrichEvent) error {
		var list []Passport
		_ = e.Record.UnmarshalJSONField("passports", &list)
		number := ""
		if len(list) > 0 {
			number = list[0].Number
		}
		e.Record.WithCustomData(true)
		e.Record.Set(legacyNumberField, number)
		return e.Next()
	})
}

func acceptLegacy(e *core.RecordRequestEvent) error {
	info, err := e.RequestInfo()
	if err != nil {
		return err
	}
	number, isLegacy := info.Body[legacyNumberField].(string)
	if _, hasList := info.Body["passports"]; !isLegacy || hasList {
		return e.Next()
	}

	var list []Passport
	var additional []map[string]any
	_ = e.Record.UnmarshalJSONField("passports", &list)
	_ = e.Record.UnmarshalJSONField("additionalFields", &additional)
	list, additional = AddLegacy(list, number, additional)
	if additional == nil {
		additional = []map[string]any{}
	}
	e.Record.Set("passports", list)
	e.Record.Set("additionalFields", additional)
	return e.Next()
}
