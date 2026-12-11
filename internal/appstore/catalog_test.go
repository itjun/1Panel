package appstore

import "testing"

func TestDefaultCatalogLoads(t *testing.T) {
	c, err := Default()
	if err != nil {
		t.Fatal(err)
	}
	if len(c.Categories) == 0 || len(c.Items) == 0 {
		t.Fatalf("empty catalog: categories=%d items=%d", len(c.Categories), len(c.Items))
	}
	it, m, err := c.FindMethod("docker", MethodOfficial)
	if err != nil {
		t.Fatal(err)
	}
	if it.Name != "Docker" || m.Script == "" {
		t.Fatalf("unexpected docker official: %+v %+v", it, m)
	}
	b, err := c.ScriptBytes(m.Script)
	if err != nil || len(b) == 0 {
		t.Fatalf("script: %v len=%d", err, len(b))
	}
	methods := FilterItemMethods(*it, "ubuntu", "x86_64")
	if len(methods) < 2 {
		t.Fatalf("expected official+apt for docker on ubuntu/amd64, got %d", len(methods))
	}
	if IsDebianFamily("fedora") {
		t.Fatal("fedora should not be debian family")
	}
}
