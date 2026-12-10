//go:build darwin || linux || windows

package localsys

import (
	"os"
	"testing"
)

func TestStorageDirNameWindowsDriveRoot(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{`D:\`, `D:\`},
		{`d:\`, `D:\`},
		{`C:`, `C:\`},
		{`C:/`, `C:\`},
		{`C:\Users`, `Users`},
		{`D:\Games\Foo`, `Foo`},
		{`/Users/a`, `a`},
		{`/`, `/`},
	}
	for _, tc := range cases {
		got := storageDirName(tc.in)
		if got != tc.want {
			t.Fatalf("storageDirName(%q)=%q want %q", tc.in, got, tc.want)
		}
	}
}

func TestWindowsDriveRootName(t *testing.T) {
	name, ok := windowsDriveRootName(`E:\`)
	if !ok || name != `E:\` {
		t.Fatalf("got %q %v", name, ok)
	}
	if _, ok := windowsDriveRootName(`E:\data`); ok {
		t.Fatal("non-root should not match")
	}
}

func TestDisplayRootName(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"/Applications", "/Applications"},
		{"/Library", "/Library"},
		{"/opt/homebrew", "/opt/homebrew"},
		{"/usr/local", "/usr/local"},
		{`D:\`, `D:\`},
		{`d:/`, `D:\`},
		{`C:`, `C:\`},
	}
	for _, tc := range cases {
		got := displayRootName(tc.in)
		if got != tc.want {
			t.Fatalf("displayRootName(%q)=%q want %q", tc.in, got, tc.want)
		}
	}
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		t.Skip("no home dir")
	}
	if got := displayRootName(home); got != "~" {
		t.Fatalf("displayRootName(home)=%q want ~", got)
	}
}
