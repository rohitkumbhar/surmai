package routes

import (
	"backend/trips/import"
	"backend/trips/import/zip"
	"errors"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"net/http"
)

func ImportTrip(e *core.RequestEvent) error {

	info, riErr := e.RequestInfo()
	if riErr != nil {
		return riErr
	}
	currentUserId := info.Auth.Id

	file, _, err := e.Request.FormFile("tripData")
	if err != nil {
		return err
	}

	defer file.Close()

	tripId, importError := _import.Import(e.App, file, currentUserId)
	if errors.Is(importError, zip.ErrTooLarge) {
		return e.Error(http.StatusRequestEntityTooLarge, "This archive is too large once it is unpacked.", nil)
	}
	if importError != nil {
		return importError
	}

	return e.JSON(http.StatusOK, map[string]any{"tripId": tripId})
}
