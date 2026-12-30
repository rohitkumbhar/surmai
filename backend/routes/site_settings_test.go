package routes_test

import (
	"backend/testutil"
	"net/http"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/tests"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

func TestSiteSettings(t *testing.T) {
	scenarios := []tests.ApiScenario{
		{
			Name:           "signups are enabled by default",
			Method:         http.MethodGet,
			URL:            "/site-settings.json",
			TestAppFactory: testutil.AppFactory(nil),
			ExpectedStatus: http.StatusOK,
			ExpectedContent: []string{
				`"signupsEnabled":true`,
				`"emailEnabled":false`,
				`"demoMode":false`,
			},
		},
		{
			Name:   "signups are disabled when users cannot be created",
			Method: http.MethodGet,
			URL:    "/site-settings.json",
			TestAppFactory: testutil.AppFactory(func(t testing.TB, app *tests.TestApp) {
				users, err := app.FindCollectionByNameOrId("users")
				if err != nil {
					t.Fatal(err)
				}
				users.CreateRule = nil
				if err := app.Save(users); err != nil {
					t.Fatal(err)
				}
			}),
			ExpectedStatus:  http.StatusOK,
			ExpectedContent: []string{`"signupsEnabled":false`},
		},
		{
			Name:   "signups are enabled when only the form makes accounts",
			Method: http.MethodGet,
			URL:    "/site-settings.json",
			TestAppFactory: testutil.AppFactory(func(t testing.TB, app *tests.TestApp) {
				users, err := app.FindCollectionByNameOrId("users")
				if err != nil {
					t.Fatal(err)
				}
				users.CreateRule = types.Pointer(`@request.context != "oauth2"`)
				if err := app.Save(users); err != nil {
					t.Fatal(err)
				}
			}),
			ExpectedStatus:  http.StatusOK,
			ExpectedContent: []string{`"signupsEnabled":true`},
		},
	}

	for _, scenario := range scenarios {
		scenario.Test(t)
	}
}
