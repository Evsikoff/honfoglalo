// Command banquiz — сервер обучающей игры-викторины: отдаёт страницу (web/) и API для неё.
// Данные лежат в Supabase, в схеме banquiz (sql/); сервер вызывает её функции через REST API.
// Настройки можно передать через окружение или .env в рабочем каталоге; окружение имеет приоритет.
//
//	SUPABASE_URL=https://<проект>.supabase.co SUPABASE_SERVICE_KEY=<секретный ключ> go run ./banquiz
//
// Потом: http://localhost:8790/
//
// Вторая команда размечает вопросы подтемами с помощью Gemini (classify.go):
//
//	go run ./banquiz subtopics -dry-run -limit 5
package main

import (
	"context"
	"embed"
	"flag"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"strconv"
	"time"
)

//go:embed web
var embeddedWeb embed.FS

func main() {
	if len(os.Args) > 1 && os.Args[1] == "subtopics" {
		os.Exit(subtopicsCommand(os.Args[2:]))
	}
	addr := flag.String("addr", envOr("BANQUIZ_ADDR", ":8790"), "адрес, на котором слушает сервер")
	webDir := flag.String("web", "", "отдавать страницу из этой папки, а не встроенную (удобно при разработке)")
	open := flag.Bool("open", false, "открыть игру в браузере после запуска сервера (Windows)")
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

	listener, err := net.Listen("tcp", *addr)
	if err != nil {
		log.Fatalf("Cannot start iTeam Lead on %s. If the port is busy, close the previous server and try again. %v", *addr, err)
	}

	team := newTeamHub(teamSupabase{db})
	go team.run(context.Background())

	a := &app{db: db, config: db, static: http.FileServer(http.FS(web)), courses: os.DirFS("assets/courses"),
		ai: ai, team: team, voice: voiceFromEnv()}
	srv := &http.Server{
		Addr:              *addr,
		Handler:           a.routes(),
		ReadHeaderTimeout: 10 * time.Second,
	}
	url := "http://localhost:" + strconv.Itoa(listener.Addr().(*net.TCPAddr).Port) + "/"
	log.Printf("banquiz: %s (база: %s)", url, db.base)
	if *open {
		go func() {
			if err := exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", url).Run(); err != nil {
				log.Printf("Open %s in your browser: %v", url, err)
			}
		}()
	}
	log.Fatal(srv.Serve(listener))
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
