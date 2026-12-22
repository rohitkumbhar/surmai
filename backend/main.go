package main

import (
	"backend/app"
	"backend/cache"
	_ "backend/migrations"
	"backend/useragent"

	"fmt"
	"log"
	"os"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase"
	"github.com/joho/godotenv"
)

func main() {

	// loosely check if it was executed using "go run"
	isGoRun := strings.HasPrefix(os.Args[0], os.TempDir()) ||
		strings.Contains(os.Args[0], "go-build")

	if isGoRun {
		if err := godotenv.Load(); err != nil {
			fmt.Printf("Error loading .env file: %v\n", err)
			fmt.Println("Continuing with system environment variables")
		}
	}

	surmai := &app.SurmaiApp{
		Pb: pocketbase.NewWithConfig(pocketbase.Config{
			DefaultDev:     isGoRun,
			DefaultDataDir: os.Getenv("PB_DATA_DIRECTORY"),
		}),
		DemoMode:   os.Getenv("SURMAI_DEMO_MODE") == "true",
		AdminEmail: os.Getenv("SURMAI_ADMIN_EMAIL"),
		Version:    GetRevisionInfo(),
	}

	useragent.SetVersion(surmai.Version.Tag)
	cache.InitCache()
	surmai.BuildTimezoneFinder()
	surmai.BindMigrations(isGoRun)
	surmai.BindRoutes()
	surmai.BindEventHooks()
	surmai.StartJobs()

	if err := surmai.Pb.Start(); err != nil {
		log.Fatal(err)
	}
}
