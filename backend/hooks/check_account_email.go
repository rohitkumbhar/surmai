package hooks

import (
	"ganigeorgiev.com/pocketbase/dbx"
	validation "ganigeorgiev.com/pocketbase/ozzo-validation/v4"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// CheckAccountEmail refuses an address that another account has, whatever its
// capitals: invitations go by the address, so both accounts could answer them.
// The index on the addresses does the same, except on servers that already had
// two such accounts. Those can still be changed in every other way.
func CheckAccountEmail(e *core.RecordEvent) error {
	email := e.Record.Email()
	if email != "" && (e.Record.IsNew() || email != e.Record.Original().Email()) {
		others, err := e.App.CountRecords(e.Record.Collection(),
			dbx.NewExp("[[email]] = {:email} COLLATE NOCASE AND [[id]] != {:id}", dbx.Params{"email": email, "id": e.Record.Id}))
		if err != nil {
			return err
		}
		if others > 0 {
			return validation.Errors{
				core.FieldNameEmail: validation.NewError("validation_not_unique", "Value must be unique."),
			}
		}
	}
	return e.Next()
}
