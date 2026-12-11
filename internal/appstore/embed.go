package appstore

import "embed"

//go:embed catalog/items.yaml catalog/scripts
var catalogFS embed.FS
