package agent

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestScanDiskTreeBasic(t *testing.T) {
	root := t.TempDir()
	mustWrite := func(rel string, n int) {
		p := filepath.Join(root, rel)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		b := make([]byte, n)
		if err := os.WriteFile(p, b, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	mustWrite("a/big.bin", 8192)
	mustWrite("a/nested/x.bin", 4096)
	mustWrite("b/small.bin", 100)

	result, err := scanDiskTree(context.Background(), root, 4, 20)
	if err != nil {
		t.Fatal(err)
	}
	if result.Root.Size == 0 {
		t.Fatalf("root size=0: %+v", result.Root)
	}
	if len(result.Root.Children) == 0 {
		t.Fatal("no children")
	}
	var foundA bool
	for _, c := range result.Root.Children {
		if c.Name == "a" && c.IsDir && c.Size > 0 {
			foundA = true
			if len(c.Children) == 0 {
				t.Fatal("dir a has no children")
			}
		}
	}
	if !foundA {
		t.Fatalf("missing dir a: %+v", result.Root.Children)
	}
}
