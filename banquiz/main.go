// Command banquiz — сервер обучающей игры-викторины: отдаёт страницу (web/) и API для неё.
// Данные лежат в Supabase, в схеме banquiz (sql/); сервер вызывает её функции через REST API.
// Настройки можно передать через окружение или .env в рабочем каталоге; окружение имеет приоритет.
//
//	SUPABASE_URL=https://<проект>.supabase.co SUPABASE_SERVICE_KEY=<секретный ключ> go run ./banquiz
//
// Потом: http://localhost:8790/
package main

import (
	"embed"
	"flag"
	"io/fs"
	"log"
	"net/http"
	"os"
	"time"
)

//go:embed web
var embeddedWeb embed.FS

func main() {
	addr := flag.String("addr", envOr("BANQUIZ_ADDR", ":8790"), "адрес, на котором слушает сервер")
	webDir := flag.String("web", "", "отдавать страницу из этой папки, а не встроенную (удобно при разработке)")
	flag.Parse()

	envValues, err := loadEnvFile(".env")
	if err != nil {
		log.Fatalf("загрузка .env: %v", err)
	}
	db, err := newSupabase(os.Getenv("SUPABASE_URL"),
		firstEnv("SUPABASE_SERVICE_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY"))
	if err != nil {
		log.Fatal(err)
	}
	ai, aiErr := newGeminiFromEnv(envValues)
	if aiErr != nil {
		log.Printf("banquiz: генерация ответов через ИИ отключена: %v", aiErr)
	}

	var web fs.FS
	if *webDir != "" {
		web = os.DirFS(*webDir)
	} else {
		web, _ = fs.Sub(embeddedWeb, "web")
	}

	a := &app{db: db, static: http.FileServer(http.FS(web)), ai: ai}
	srv := &http.Server{
		Addr:              *addr,
		Handler:           a.routes(),
		ReadHeaderTimeout: 10 * time.Second,
	}
	log.Printf("banquiz: http://localhost%s/ (база: %s)", *addr, db.base)
	log.Fatal(srv.ListenAndServe())
}

func envOr(name, def string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return def
}

func firstEnv(names ...string) string {
	for _, n := range names {
		if v := os.Getenv(n); v != "" {
			return v
		}
	}
	return ""
}
