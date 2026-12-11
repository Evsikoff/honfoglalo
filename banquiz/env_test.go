package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLoadEnvFile(t *testing.T) {
	const newKey = "BANQUIZ_TEST_ENV_NEW"
	oldValue, existed := os.LookupEnv(newKey)
	if err := os.Unsetenv(newKey); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if existed {
			os.Setenv(newKey, oldValue)
		} else {
			os.Unsetenv(newKey)
		}
	})
	t.Setenv("BANQUIZ_TEST_ENV_EXISTING", "original")
	t.Setenv("HTTPS_PROXY", "")

	path := filepath.Join(t.TempDir(), ".env")
	content := "\uFEFF# комментарий\n" +
		"export BANQUIZ_TEST_ENV_EXISTING='changed'\n" +
		newKey + "=\"new value\"\n" +
		"HTTPS_PROXY=http://127.0.0.1:3128\n"
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	values, err := loadEnvFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if got := os.Getenv("BANQUIZ_TEST_ENV_EXISTING"); got != "original" {
		t.Fatalf("существующая переменная перезаписана: %q", got)
	}
	if got := os.Getenv(newKey); got != "new value" {
		t.Fatalf("%s = %q", newKey, got)
	}
	if got := os.Getenv("HTTPS_PROXY"); got != "" {
		t.Fatalf("прокси из .env попал в общее окружение: %q", got)
	}
	if got := values["HTTPS_PROXY"]; got != "http://127.0.0.1:3128" {
		t.Fatalf("прокси не сохранён для Gemini: %q", got)
	}
	if _, err := loadEnvFile(filepath.Join(t.TempDir(), "missing.env")); err != nil {
		t.Fatalf("отсутствующий файл: %v", err)
	}
}

func TestLoadEnvFileRejectsInvalidLine(t *testing.T) {
	path := filepath.Join(t.TempDir(), ".env")
	if err := os.WriteFile(path, []byte("не переменная"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := loadEnvFile(path); err == nil {
		t.Fatal("ожидали ошибку для строки без имени и значения")
	}
}

func TestFirstConfigValue(t *testing.T) {
	t.Setenv("GEMINI_PROXY_URL", "")
	t.Setenv("HTTPS_PROXY", "http://system:10809")
	values := map[string]string{"gemini_proxy_url": "http://file:8080"}
	if got := firstConfigValue(values, "GEMINI_PROXY_URL", "HTTPS_PROXY"); got != "http://file:8080" {
		t.Fatalf("приоритет .env над системным прокси: %q", got)
	}

	if got := firstConfigValue(map[string]string{}, "GEMINI_PROXY_URL", "HTTPS_PROXY"); got != "http://system:10809" {
		t.Fatalf("значение из окружения, когда в .env его нет: %q", got)
	}
}
