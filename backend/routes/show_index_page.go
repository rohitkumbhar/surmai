package routes

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"os"
)

func ShowIndexPage(e *core.RequestEvent) error {
	return e.FileFS(os.DirFS("./pb_public"), router.IndexPage)
}
