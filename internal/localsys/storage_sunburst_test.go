//go:build darwin || linux || windows

package localsys

import (
	"os"
	"path/filepath"
	"testing"
)

func TestStorageSunburstFromDirs(t *testing.T) {
	root := t.TempDir()
	a := filepath.Join(root, "a")
	b := filepath.Join(root, "a", "b")
	if err := os.MkdirAll(b, 0o755); err != nil {
		t.Fatal(err)
	}

	eng := &storageEngine{
		state: "done",
		dirs: map[string]*scanDir{
			root: {path: root, name: filepath.Base(root), size: 300, kids: []string{"a"}},
			a:    {path: a, name: "a", size: 300, kids: []string{"b"}},
			b:    {path: b, name: "b", size: 100, kids: nil},
		},
		roots:          []string{root},
		containerAvail: 50,
	}
	// 跳过 ensureStorageLoaded 读本机缓存，避免污染夹具
	eng.loadOnce.Do(func() {})
	prev := storage
	storage = eng
	t.Cleanup(func() { storage = prev })

	node, err := StorageSunburst("", 3)
	if err != nil {
		t.Fatal(err)
	}
	if node.Name != "本机" {
		t.Fatalf("name=%q", node.Name)
	}
	if node.FreeBytes != 50 {
		t.Fatalf("free=%d", node.FreeBytes)
	}
	if len(node.Children) == 0 {
		t.Fatal("no children")
	}
	child := node.Children[0]
	if child.Path != root {
		t.Fatalf("child path=%q want %q", child.Path, root)
	}
	if len(child.Children) == 0 {
		t.Fatal("expected nested children")
	}
	if node.Size != 300 {
		t.Fatalf("size=%d want walked total when container used is unknown", node.Size)
	}
}

func TestStorageSunburstHiddenRaisesRootToContainerUsed(t *testing.T) {
	root := t.TempDir()
	eng := &storageEngine{
		state: "done",
		dirs: map[string]*scanDir{
			root: {path: root, name: filepath.Base(root), size: 300},
		},
		roots:          []string{root},
		containerUsed:  500,
		containerAvail: 50,
	}
	eng.loadOnce.Do(func() {})
	prev := storage
	storage = eng
	t.Cleanup(func() { storage = prev })

	node, err := StorageSunburst("", 2)
	if err != nil {
		t.Fatal(err)
	}
	if node.Size != 500 {
		t.Fatalf("size=%d want container used", node.Size)
	}
	var hidden *StorageNode
	for i := range node.Children {
		if node.Children[i].Name == "隐藏空间" {
			hidden = &node.Children[i]
		}
	}
	if hidden == nil || hidden.Size != 200 || !hidden.IsAggregate {
		t.Fatalf("hidden=%+v", hidden)
	}
}
