package app

import (
	"backend/flightwatch"
	"backend/hooks"
	"backend/jobs"
	"backend/mcpserver"
	"backend/middleware"
	"backend/notices"
	"backend/passports"
	"backend/photos"
	"backend/pois"
	R "backend/routes"
	"backend/timezones"
	"backend/travellers"
	"backend/tripdates"
	"backend/types"
	"os"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase"
	"ganigeorgiev.com/pocketbase/pocketbase/apis"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/plugins/migratecmd"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/routine"
	"github.com/ringsaturn/tzf"
)

type SurmaiApp struct {
	Pb             *pocketbase.PocketBase
	DemoMode       bool
	AdminEmail     string
	Version        types.VersionInfo
	TimezoneFinder tzf.F
}

func (surmai *SurmaiApp) BindRoutes() {
	surmai.RegisterRoutes(surmai.Pb)
}

// RegisterRoutes binds all Surmai routes to the given app. It is separate from
// BindRoutes so tests can register the routes on a PocketBase test app.
func (surmai *SurmaiApp) RegisterRoutes(app core.App) {

	app.OnServe().BindFunc(func(se *core.ServeEvent) error {

		se.Router.POST("/impersonate", R.ImpersonateAction).Bind(apis.RequireSuperuserAuth())

		adminRoutes := se.Router.Group("/api/surmai/settings")
		adminRoutes.Bind(apis.RequireSuperuserAuth())
		adminRoutes.POST("/invite-user", R.CreateAccountInvitation)
		adminRoutes.POST("/email-verification", R.SetEmailVerification)
		adminRoutes.POST("/datasets", func(e *core.RequestEvent) error {
			return R.LoadDataset(e, surmai.TimezoneFinder)
		})
		adminRoutes.GET("/places-explorer", R.PlacesExplorerStatus)
		adminRoutes.POST("/places-explorer/refresh", R.RefreshPlacesExplorer)
		adminRoutes.GET("/travellers", R.ListTravellers)
		adminRoutes.POST("/travellers/merge/preview", R.PreviewTravellerMerge)
		adminRoutes.POST("/travellers/merge", R.MergeTravellers)
		adminRoutes.GET("/travellers/{id}/deletion", R.PreviewTravellerDeletion)
		adminRoutes.DELETE("/travellers/{id}", R.DeleteTraveller)
		adminRoutes.POST("/immich/check", R.CheckImmichServer)
		adminRoutes.POST("/airtrail/check", R.CheckAirTrailServer)

		assistantRoutes := se.Router.Group("/api/surmai/assistant")
		assistantRoutes.Bind(apis.RequireSuperuserAuth())
		assistantRoutes.POST("/test-prompt", R.TestOpenAiEndpoint)
		assistantRoutes.POST("/test-imap", R.TestImapConnectivity)
		assistantRoutes.POST("/import-bookings/trigger", R.ImportBookingsNow)
		assistantRoutes.POST("/test", R.DryRunAssistantEmail)

		// These routes are handled by React Router to load the appropriate component
		// It's possible that these routes are bookmarked and are loaded directly
		// in the browser. Return the index.html and let the React router take over
		se.Router.GET("/login", R.ShowIndexPage).Bind()
		se.Router.GET("/trips/{path...}", R.ShowIndexPage).Bind()
		se.Router.GET("/settings", R.ShowIndexPage).Bind()
		se.Router.GET("/settings/{path...}", R.ShowIndexPage).Bind()
		se.Router.GET("/profile", R.ShowIndexPage).Bind()
		se.Router.GET("/invitations", R.ShowIndexPage).Bind()
		se.Router.GET("/travellers", R.ShowIndexPage).Bind()
		se.Router.GET("/travel-board", R.ShowIndexPage).Bind()
		se.Router.GET("/register", R.ShowIndexPage).Bind()

		// Create invited user
		se.Router.POST("/api/surmai/create-user", R.CreateInvitedUser).Bind()

		// Import a new trip
		se.Router.POST("/api/surmai/trip/import", R.ImportTrip).Bind(apis.RequireAuth())

		// Ops on existing trips
		tripRoutes := se.Router.Group("/api/surmai/trip/{tripId}")
		tripRoutes.Bind(apis.RequireAuth(), middleware.RequireTripAccess())
		tripRoutes.GET("/collaborators", R.GetTripCollaborators)
		tripRoutes.GET("/invitations", R.ListTripInvitations)
		tripRoutes.DELETE("/invitations/{invitationId}", R.CancelTripInvitation)
		tripRoutes.GET("/expenses/summary", R.GetTripExpenseSummary)
		tripRoutes.POST("/export", R.ExportTrip)
		tripRoutes.POST("/calendar", R.GenerateIcsData)
		tripRoutes.POST("/save-transportation", R.SaveTransportation)
		tripRoutes.POST("/save-lodging", R.SaveLodging)
		tripRoutes.POST("/save-activity", R.SaveActivity)
		// Someone who may only read the trip can tick their own list entries
		// and write in the journal, so SyncTrip checks each change itself
		tripRoutes.POST("/sync", R.SyncTrip).
			Bind(middleware.RequireTripReadAccess()).Unbind(middleware.RequireTripAccessId)
		tripRoutes.POST("/explore-places", R.ExplorePlaces)
		tripRoutes.POST("/search-places", R.SearchPlaces)
		// Albums are listed and removed through their collection
		tripRoutes.POST("/albums/check", R.CheckTripAlbum)
		tripRoutes.POST("/albums", R.AddTripAlbum)
		tripRoutes.GET("/photos", R.ListTripPhotos)
		tripRoutes.GET("/albums/{albumId}/photos/{photoId}/{size}", R.GetTripPhoto)
		// Flights from and to the user's AirTrail, only when they ask. The
		// links belong to the user, so reading the trip is enough.
		tripRoutes.GET("/airtrail/flights", R.ListAirTrailFlights)
		tripRoutes.POST("/airtrail/flights", R.AddFlightToAirTrail).
			Bind(middleware.RequireTripReadAccess()).Unbind(middleware.RequireTripAccessId)
		tripRoutes.GET("/airtrail/links", R.ListAirTrailLinks)
		tripRoutes.POST("/airtrail/links", R.LinkAirTrailFlight).
			Bind(middleware.RequireTripReadAccess()).Unbind(middleware.RequireTripAccessId)
		tripRoutes.DELETE("/airtrail/links/{transportationId}", R.UnlinkAirTrailFlight).
			Bind(middleware.RequireTripReadAccess()).Unbind(middleware.RequireTripAccessId)

		// MCP server, for connecting an AI assistant to the user's trips. It
		// authenticates with personal access tokens rather than sessions, and
		// answers 404 unless an admin has turned it on.
		mcpHandler := mcpserver.NewHandler(se.App, surmai.Version.Tag, surmai.TimezoneFinder)
		// The transport is stateless, so GET and DELETE only answer 405, as the
		// spec allows. PocketBase answers 401 to any Authorization header that
		// is not one of its own auth tokens; MCP tokens are checked by the
		// handler instead, so that check is left out on these routes.
		for _, route := range []*router.Route[*core.RequestEvent]{
			se.Router.POST(mcpserver.Path, mcpHandler.Serve),
			se.Router.GET(mcpserver.Path, mcpHandler.Serve),
			se.Router.DELETE(mcpserver.Path, mcpHandler.Serve),
		} {
			route.Unbind(apis.DefaultRejectUnknownTokenMiddlewareId)
		}
		mcpRoutes := se.Router.Group("/api/surmai/mcp-tokens")
		mcpRoutes.Bind(apis.RequireAuth("users"))
		mcpRoutes.GET("/status", mcpserver.Status)
		mcpRoutes.POST("", mcpserver.CreateToken)

		// Notifications on the user's phones and computers
		pushRoutes := se.Router.Group("/api/surmai/push")
		pushRoutes.Bind(apis.RequireAuth("users"))
		pushRoutes.GET("", R.GetPush)
		pushRoutes.POST("/devices", R.RegisterPushDevice)
		pushRoutes.POST("/devices/remove", R.RemovePushDevice)
		pushRoutes.POST("/test", R.TestPushDevice)

		// The user's own AirTrail account
		airTrailRoutes := se.Router.Group("/api/surmai/airtrail")
		airTrailRoutes.Bind(apis.RequireAuth("users"))
		airTrailRoutes.GET("", R.GetAirTrail)
		airTrailRoutes.POST("/account", R.ConnectAirTrail)
		airTrailRoutes.DELETE("/account", R.DisconnectAirTrail)

		se.Router.GET("/api/surmai/expenses/summary", R.GetExpenseSummary).Bind(apis.RequireAuth("users"))

		// General Utility Routes
		se.Router.GET("/api/surmai/places", R.FindPlaces).Bind(apis.RequireAuth())
		se.Router.GET("/api/surmai/flight-route/{flightNumber}",
			func(e *core.RequestEvent) error {
				return R.GetFlightRoute(e, surmai.TimezoneFinder)
			},
		).Bind(apis.RequireAuth())
		se.Router.GET("/api/surmai/transportations/{id}/flight-status", func(e *core.RequestEvent) error {
			return R.GetFlightStatus(e, time.Now)
		}).Bind(apis.RequireAuth("users"))

		// Public routes
		se.Router.GET("/site-settings.json", func(e *core.RequestEvent) error {
			return R.SiteSettings(e, surmai.DemoMode, surmai.Version)
		}).Bind()

		// serves static files from the provided public dir (if exists)
		se.Router.GET("/{path...}", apis.Static(os.DirFS("./pb_public"), false))
		return se.Next()
	})
}

func (surmai *SurmaiApp) BindMigrations(isGoRun bool) {

	migratecmd.MustRegister(surmai.Pb, surmai.Pb.RootCmd, migratecmd.Config{
		// enable auto creation of migration files when making collection changes in the Dashboard
		// (the isGoRun check is to enable it only during development)
		Automigrate: isGoRun,
	})

}

func (surmai *SurmaiApp) BuildTimezoneFinder() {

	finder, err := tzf.NewDefaultFinder()
	if err != nil {
		panic(err)
	}
	surmai.TimezoneFinder = finder

}

func (surmai *SurmaiApp) BindEventHooks() {
	surmai.RegisterEventHooks(surmai.Pb)
}

// RegisterEventHooks binds all Surmai record hooks to the given app. It is
// separate from BindEventHooks so tests can register the hooks on a PocketBase test app.
func (surmai *SurmaiApp) RegisterEventHooks(app core.App) {
	app.OnRecordCreate("trips").BindFunc(func(e *core.RecordEvent) error {
		return hooks.AddTimezoneToDestinations(e, surmai.TimezoneFinder)
	})

	app.OnRecordUpdate("trips").BindFunc(func(e *core.RecordEvent) error {
		return hooks.AddTimezoneToDestinations(e, surmai.TimezoneFinder)
	})

	app.OnRecordEnrich("trips").BindFunc(hooks.AddTripAccessAttribute)
	app.OnRecordValidate("trip_list_items").BindFunc(hooks.CheckListItem)
	app.OnRecordUpdateRequest("trip_list_items").BindFunc(hooks.RestrictListItemUpdate)
	app.OnRecordCreate("trip_journal").BindFunc(hooks.SignJournalNote)
	app.OnRecordUpdate("trip_journal").BindFunc(hooks.SignJournalNote)
	app.OnRecordUpdate("users").BindFunc(hooks.RenameJournalAuthor)

	app.OnRecordCreateRequest("invitations").BindFunc(hooks.CreateTripCollaborationInvitation)
	app.OnRecordUpdateRequest("invitations").BindFunc(hooks.UpdateTripCollaborationInvitation)
	app.OnRecordAfterDeleteSuccess("invitations").BindFunc(hooks.SettleDeletedInvitation)

	app.OnRecordValidate("users").BindFunc(hooks.CheckAccountEmail)
	app.OnRecordAuthWithOAuth2Request("users").BindFunc(hooks.UseProviderEmail)
	app.OnRecordCreate("users").BindFunc(hooks.AssignTravellerProfileOnUserCreate)
	app.OnRecordCreate("users").BindFunc(hooks.CreateNotificationsForNewUser)
	app.OnRecordUpdate("users").BindFunc(hooks.AssignTravellerProfileOnUserVerified)
	mcpserver.BindHooks(app)
	notices.BindHooks(app)
	timezones.BindHooks(app, surmai.TimezoneFinder)
	tripdates.BindHooks(app)
	app.OnCollectionAfterUpdateSuccess("users").BindFunc(hooks.VerifySuperuserAccounts)

	app.OnRecordCreate("announcements").BindFunc(hooks.CreateNotificationsForAnnouncement)

	app.OnRecordUpdateRequest("traveller_profiles").BindFunc(hooks.RestrictManagersUpdate)
	app.OnRecordEnrich("traveller_profiles").BindFunc(hooks.EnrichTravellerProfileManagers)
	passports.BindHooks(app)
	photos.BindHooks(app)
	travellers.BindHooks(app)
	pois.BindHooks(app)
}

func (surmai *SurmaiApp) StartJobs() {
	surmai.startInvitationCleanupJob()
	surmai.startDemoModeSetupJob()
	surmai.startSyncCurrencyConversionRatesJob()
	surmai.startEmailSyncJob()
	surmai.startCleanupExpiredContentJob()
	surmai.startFollowFlightsJob()
	surmai.startPlacesExplorerJob()
	surmai.updateDatasets()
}

// updateDatasets brings the places, airports and airlines up to date after an
// update. It runs next to the requests, which find the old ones until then.
func (surmai *SurmaiApp) updateDatasets() {
	surmai.Pb.OnServe().BindFunc(func(se *core.ServeEvent) error {
		routine.FireAndForget(func() { jobs.UpdateDatasets(se.App, surmai.TimezoneFinder) })
		return se.Next()
	})
}

// startPlacesExplorerJob keeps the places around the destinations of trips
// there and up to date, while the destination explorer is on.
func (surmai *SurmaiApp) startPlacesExplorerJob() {
	surmai.Pb.OnServe().BindFunc(func(se *core.ServeEvent) error {
		if err := pois.Start(se.App); err != nil {
			se.App.Logger().Error("Could not prepare the places of the explorer", "error", err)
		}
		return se.Next()
	})
}

// startFollowFlightsJob tells people about changes to their flights, once an
// administrator turns that on. A run looks up only the flights that are due.
func (surmai *SurmaiApp) startFollowFlightsJob() {
	surmai.Pb.Cron().MustAdd("FollowFlightsJob", "*/5 * * * *", func() {
		flightwatch.Run(surmai.Pb.App, time.Now)
	})
}

func (surmai *SurmaiApp) startSyncCurrencyConversionRatesJob() {

	job := &jobs.SyncCurrencyDataJob{
		App: surmai.Pb.App,
	}

	// run job every hour
	surmai.Pb.Cron().MustAdd("SyncCurrencyDataJob", "0 * * * *", func() {
		job.Execute()
	})
}

func (surmai *SurmaiApp) startInvitationCleanupJob() {

	job := &jobs.CleanupInvitationsJob{
		App: surmai.Pb.App,
	}

	surmai.Pb.Cron().MustAdd("CleanupInvitationsJob", "0 * * * *", func() {
		job.Execute()
	})
}

func (surmai *SurmaiApp) startDemoModeSetupJob() {
	if surmai.DemoMode {

		password := os.Getenv("SURMAI_DEMO_PASSWORD")
		if password == "" {
			password = "vi#c8Euuf16idhbG"
		}

		job := &jobs.ImportDemoDataJob{
			App:          surmai.Pb.App,
			AdminEmail:   surmai.AdminEmail,
			DemoEmail:    "demo@surmai.app",
			DemoPassword: password,
			DemoTripsDir: jobs.FindDemoTripsDir(),
		}

		// A new demo server gets its demo user and trips as it starts, not at
		// the next full hour; the reset then repeats every hour
		surmai.Pb.OnServe().BindFunc(func(se *core.ServeEvent) error {
			go job.Execute()
			return se.Next()
		})
		surmai.Pb.Cron().MustAdd("ImportDemoDataJob", "0 * * * *", func() {
			job.Execute()
		})
	}
}

func (surmai *SurmaiApp) startEmailSyncJob() {
	job := &jobs.ImportBookingsFromEmailJob{
		App: surmai.Pb.App,
	}

	// check email every 30th minutes
	// this is assuming:
	// - a delay of max 15 mins is acceptable
	// - we will finish processing a batch of emails in 15 minutes
	surmai.Pb.Cron().MustAdd("ImportBookingsFromEmailJob", "*/15 * * * *", func() {
		job.Execute()
	})
}

func (surmai *SurmaiApp) startCleanupExpiredContentJob() {
	job := &jobs.CleanupExpiredContentJob{
		App: surmai.Pb.App,
	}

	// Run daily at 3am
	surmai.Pb.Cron().MustAdd("CleanupExpiredContentJob", "0 3 * * *", func() {
		job.Execute()
	})
}
