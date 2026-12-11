package appdata

import (
	"os"
	"path/filepath"
	"testing"
)

func prepareConfigHome(t *testing.T) string {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home) // Windows
	cfg, err := os.UserConfigDir()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(cfg, 0o755); err != nil {
		t.Fatal(err)
	}
	return cfg
}

func TestMigrateLegacyRenamesWhenTargetMissing(t *testing.T) {
	cfg := prepareConfigHome(t)
	if err := os.MkdirAll(filepath.Join(cfg, LegacyDirName), 0o755); err != nil {
		t.Fatal(err)
	}
	marker := filepath.Join(cfg, LegacyDirName, "panel.json")
	if err := os.WriteFile(marker, []byte(`{}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := MigrateLegacy(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(cfg, DirName, "panel.json")); err != nil {
		t.Fatalf("迁移后应能读到新目录：%v", err)
	}
	if _, err := os.Stat(filepath.Join(cfg, LegacyDirName)); !os.IsNotExist(err) {
		t.Fatalf("旧目录应已改名离开，err=%v", err)
	}
}

func TestMigrateLegacyNoopWhenTargetExists(t *testing.T) {
	cfg := prepareConfigHome(t)
	if err := os.MkdirAll(filepath.Join(cfg, DirName), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(cfg, LegacyDirName), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(cfg, LegacyDirName, "old.json"), []byte("old"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(cfg, DirName, "new.json"), []byte("new"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := MigrateLegacy(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(cfg, LegacyDirName, "old.json")); err != nil {
		t.Fatalf("目标已存在时不应动旧目录：%v", err)
	}
}
