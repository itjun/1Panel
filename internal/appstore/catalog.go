package appstore

import (
	"fmt"
	"io/fs"
	"strings"

	"gopkg.in/yaml.v3"
)

// MethodID 安装方式：官方 / APT / Docker。
type MethodID string

const (
	MethodOfficial MethodID = "official"
	MethodAPT      MethodID = "apt"
	MethodDocker   MethodID = "docker"
)

// Category 商店分类。
type Category struct {
	ID    string `json:"id" yaml:"id"`
	Label string `json:"label" yaml:"label"`
}

// VersionOption 可安装的具体版本（如 Java 8/11/17/21）。
// Package 用于 dpkg 探测；Detect 为自定义 shell 条件（二选一，优先 Detect）。
type VersionOption struct {
	ID      string `json:"id" yaml:"id"`
	Label   string `json:"label" yaml:"label"`
	Package string `json:"package,omitempty" yaml:"package,omitempty"`
	Detect  string `json:"detect,omitempty" yaml:"detect,omitempty"`
	Default bool   `json:"default,omitempty" yaml:"default,omitempty"`
}

// Method 单个组件的一种安装方式。
type Method struct {
	ID            MethodID        `json:"id" yaml:"id"`
	Label         string          `json:"label" yaml:"label"`
	NeedsRoot     bool            `json:"needsRoot" yaml:"needsRoot"`
	OS            []string        `json:"os" yaml:"os"`
	Arch          []string        `json:"arch" yaml:"arch"`
	Requires      []string        `json:"requires,omitempty" yaml:"requires,omitempty"`
	Detect        string          `json:"detect" yaml:"detect"`
	VersionCmd    string          `json:"versionCmd" yaml:"versionCmd"`
	Channel       string          `json:"channel" yaml:"channel"`
	Packages      string          `json:"packages" yaml:"packages"`
	InstallPath   string          `json:"installPath" yaml:"installPath"`
	TargetVersion string          `json:"targetVersion" yaml:"targetVersion"`
	Script        string          `json:"script" yaml:"script"`
	Uninstall     string          `json:"uninstall,omitempty" yaml:"uninstall,omitempty"`
	Note          string          `json:"note,omitempty" yaml:"note,omitempty"`
	Versions      []VersionOption `json:"versions,omitempty" yaml:"versions,omitempty"`
}

// Item 商店组件。
type Item struct {
	ID          string   `json:"id" yaml:"id"`
	Name        string   `json:"name" yaml:"name"`
	Category    string   `json:"category" yaml:"category"`
	Summary     string   `json:"summary" yaml:"summary"`
	Description string   `json:"description" yaml:"description"`
	Features    []string `json:"features,omitempty" yaml:"features,omitempty"`
	License     string   `json:"license,omitempty" yaml:"license,omitempty"`
	Website     string   `json:"website,omitempty" yaml:"website,omitempty"`
	Methods     []Method `json:"methods" yaml:"methods"`
}

type fileCatalog struct {
	Categories []Category `yaml:"categories"`
	Items      []Item     `yaml:"items"`
}

// Catalog 已加载并校验的内置目录。
type Catalog struct {
	Categories []Category
	Items      []Item
	scripts    map[string][]byte
}

var defaultCatalog *Catalog

// Default 返回内置目录（懒加载一次）。
func Default() (*Catalog, error) {
	if defaultCatalog != nil {
		return defaultCatalog, nil
	}
	c, err := Load(catalogFS)
	if err != nil {
		return nil, err
	}
	defaultCatalog = c
	return c, nil
}

// Load 从 embed FS 解析目录并校验脚本存在。
func Load(fsys fs.FS) (*Catalog, error) {
	raw, err := fs.ReadFile(fsys, "catalog/items.yaml")
	if err != nil {
		return nil, fmt.Errorf("读取 items.yaml: %w", err)
	}
	var parsed fileCatalog
	if err := yaml.Unmarshal(raw, &parsed); err != nil {
		return nil, fmt.Errorf("解析 items.yaml: %w", err)
	}
	scripts := map[string][]byte{}
	err = fs.WalkDir(fsys, "catalog/scripts", func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if d.IsDir() || !strings.HasSuffix(path, ".sh") {
			return nil
		}
		b, readErr := fs.ReadFile(fsys, path)
		if readErr != nil {
			return readErr
		}
		// catalog/scripts/docker/official.sh → scripts/docker/official.sh
		key := strings.TrimPrefix(path, "catalog/")
		scripts[key] = b
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("遍历脚本: %w", err)
	}

	catIDs := map[string]bool{}
	for _, c := range parsed.Categories {
		if c.ID == "" || c.Label == "" {
			return nil, fmt.Errorf("分类缺少 id/label")
		}
		catIDs[c.ID] = true
	}
	seenItem := map[string]bool{}
	for i := range parsed.Items {
		it := &parsed.Items[i]
		if it.ID == "" || it.Name == "" {
			return nil, fmt.Errorf("组件缺少 id/name")
		}
		if seenItem[it.ID] {
			return nil, fmt.Errorf("重复组件 id: %s", it.ID)
		}
		seenItem[it.ID] = true
		if !catIDs[it.Category] {
			return nil, fmt.Errorf("组件 %s 分类未知: %s", it.ID, it.Category)
		}
		if len(it.Methods) == 0 {
			return nil, fmt.Errorf("组件 %s 无安装方法", it.ID)
		}
		seenMethod := map[MethodID]bool{}
		for j := range it.Methods {
			m := &it.Methods[j]
			switch m.ID {
			case MethodOfficial, MethodAPT, MethodDocker:
			default:
				return nil, fmt.Errorf("组件 %s 非法 method id: %s", it.ID, m.ID)
			}
			if seenMethod[m.ID] {
				return nil, fmt.Errorf("组件 %s 重复 method: %s", it.ID, m.ID)
			}
			seenMethod[m.ID] = true
			if m.Label == "" {
				return nil, fmt.Errorf("组件 %s/%s 缺少 label", it.ID, m.ID)
			}
			if m.Script == "" {
				return nil, fmt.Errorf("组件 %s/%s 缺少 script", it.ID, m.ID)
			}
			if _, ok := scripts[m.Script]; !ok {
				return nil, fmt.Errorf("组件 %s/%s 脚本不存在: %s", it.ID, m.ID, m.Script)
			}
			if m.Uninstall == "" {
				return nil, fmt.Errorf("组件 %s/%s 缺少 uninstall", it.ID, m.ID)
			}
			if _, ok := scripts[m.Uninstall]; !ok {
				return nil, fmt.Errorf("组件 %s/%s 卸载脚本不存在: %s", it.ID, m.ID, m.Uninstall)
			}
			if m.Detect == "" {
				return nil, fmt.Errorf("组件 %s/%s 缺少 detect", it.ID, m.ID)
			}
			if strings.TrimSpace(m.VersionCmd) == "" {
				return nil, fmt.Errorf("组件 %s/%s 缺少 versionCmd", it.ID, m.ID)
			}
			if strings.TrimSpace(m.Channel) == "" || strings.TrimSpace(m.Packages) == "" || strings.TrimSpace(m.InstallPath) == "" || strings.TrimSpace(m.TargetVersion) == "" {
				return nil, fmt.Errorf("组件 %s/%s 缺少安装信息字段", it.ID, m.ID)
			}
			seenVer := map[string]bool{}
			defaultCount := 0
			for _, v := range m.Versions {
				if strings.TrimSpace(v.ID) == "" || strings.TrimSpace(v.Label) == "" {
					return nil, fmt.Errorf("组件 %s/%s 版本缺少 id/label", it.ID, m.ID)
				}
				if strings.TrimSpace(v.Package) == "" && strings.TrimSpace(v.Detect) == "" {
					return nil, fmt.Errorf("组件 %s/%s 版本 %s 须提供 package 或 detect", it.ID, m.ID, v.ID)
				}
				if seenVer[v.ID] {
					return nil, fmt.Errorf("组件 %s/%s 重复版本: %s", it.ID, m.ID, v.ID)
				}
				seenVer[v.ID] = true
				if v.Default {
					defaultCount++
				}
			}
			if defaultCount > 1 {
				return nil, fmt.Errorf("组件 %s/%s 最多一个 default（仅作推荐标记，安装仍须用户选择）", it.ID, m.ID)
			}
		}
		if strings.TrimSpace(it.Description) == "" {
			return nil, fmt.Errorf("组件 %s 缺少 description", it.ID)
		}
		if len(it.Features) == 0 {
			return nil, fmt.Errorf("组件 %s 缺少 features", it.ID)
		}
	}
	return &Catalog{
		Categories: parsed.Categories,
		Items:      parsed.Items,
		scripts:    scripts,
	}, nil
}

// FindVersion 查找方法下的版本选项。
func (m *Method) FindVersion(versionID string) (*VersionOption, error) {
	versionID = strings.TrimSpace(versionID)
	if len(m.Versions) == 0 {
		if versionID == "" {
			return nil, nil
		}
		return nil, fmt.Errorf("该安装方式不支持选择版本")
	}
	if versionID == "" {
		return nil, fmt.Errorf("请选择版本")
	}
	for i := range m.Versions {
		if m.Versions[i].ID == versionID {
			return &m.Versions[i], nil
		}
	}
	return nil, fmt.Errorf("未知版本: %s", versionID)
}

// RequiresVersion 是否必须选择版本。
func (m *Method) RequiresVersion() bool {
	return len(m.Versions) > 0
}

// Find 按 id 查找组件。
func (c *Catalog) Find(id string) (*Item, bool) {
	for i := range c.Items {
		if c.Items[i].ID == id {
			return &c.Items[i], true
		}
	}
	return nil, false
}

// FindMethod 查找组件的指定安装方式。
func (c *Catalog) FindMethod(itemID string, method MethodID) (*Item, *Method, error) {
	it, ok := c.Find(itemID)
	if !ok {
		return nil, nil, fmt.Errorf("未知组件: %s", itemID)
	}
	for i := range it.Methods {
		if it.Methods[i].ID == method {
			return it, &it.Methods[i], nil
		}
	}
	return it, nil, fmt.Errorf("组件 %s 不支持安装方式 %s", itemID, method)
}

// ScriptBytes 返回脚本内容。
func (c *Catalog) ScriptBytes(rel string) ([]byte, error) {
	b, ok := c.scripts[rel]
	if !ok {
		return nil, fmt.Errorf("脚本不存在: %s", rel)
	}
	return b, nil
}

// NormalizeArch 统一 uname -m 与常见别名。
func NormalizeArch(arch string) string {
	switch strings.ToLower(strings.TrimSpace(arch)) {
	case "x86_64", "amd64":
		return "amd64"
	case "aarch64", "arm64":
		return "arm64"
	default:
		return strings.ToLower(strings.TrimSpace(arch))
	}
}

// NormalizeOS 发行版 ID 小写。
func NormalizeOS(id string) string {
	return strings.ToLower(strings.TrimSpace(id))
}

// IsDebianFamily 是否 Debian 系。
func IsDebianFamily(osID string) bool {
	switch NormalizeOS(osID) {
	case "debian", "ubuntu":
		return true
	default:
		return false
	}
}

// MethodAvailable 判断方法是否匹配当前 OS/arch。
func MethodAvailable(m Method, osID, arch string) bool {
	osID = NormalizeOS(osID)
	arch = NormalizeArch(arch)
	if len(m.OS) > 0 {
		ok := false
		for _, o := range m.OS {
			if NormalizeOS(o) == osID {
				ok = true
				break
			}
		}
		if !ok {
			return false
		}
	}
	if len(m.Arch) > 0 {
		ok := false
		for _, a := range m.Arch {
			if NormalizeArch(a) == arch {
				ok = true
				break
			}
		}
		if !ok {
			return false
		}
	}
	return true
}

// FilterItemMethods 返回 OS/arch 可用的方法副本。
func FilterItemMethods(it Item, osID, arch string) []Method {
	out := make([]Method, 0, len(it.Methods))
	for _, m := range it.Methods {
		if MethodAvailable(m, osID, arch) {
			out = append(out, m)
		}
	}
	return out
}
