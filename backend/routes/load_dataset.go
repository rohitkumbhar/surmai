package routes

import (
	"backend/datasets"
	"errors"
	"net/http"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/ringsaturn/tzf"
)

// LoadDataset loads the places, airports or airlines that come with Surmai.
func LoadDataset(e *core.RequestEvent, finder tzf.F) error {
	info, err := e.RequestInfo()
	if err != nil {
		return err
	}
	name, _ := info.Body["name"].(string)
	count, err := datasets.Load(e.App, finder, name)
	if errors.Is(err, datasets.ErrUnknown) {
		return e.JSON(http.StatusBadRequest, map[string]int{"count": -1})
	}
	if err != nil {
		e.App.Logger().Error("Could not load a dataset", "name", name, "error", err)
		return err
	}
	return e.JSON(http.StatusOK, map[string]int64{"count": count})
}
