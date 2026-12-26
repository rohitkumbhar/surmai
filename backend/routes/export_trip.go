package routes

import (
	"backend/trips"
	"bytes"
	"encoding/base64"
	"net/http"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func ExportTrip(e *core.RequestEvent) error {
	trip := e.Get("trip").(*core.Record)

	// Kept in memory: the archive can hold passports, and a file on the server
	// could stay behind
	var tripExport bytes.Buffer

	authRecord, _ := e.RequestInfo()
	if err := trips.ExportTripArchive(e.App, trip, &tripExport, authRecord); err != nil {
		return err
	}

	return e.JSON(http.StatusOK, map[string]string{
		"data": base64.StdEncoding.EncodeToString(tripExport.Bytes()),
	})
}
