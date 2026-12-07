package monitor

// DiskTreeNode 远程磁盘扇形用的目录树节点。
type DiskTreeNode struct {
	Name        string         `json:"name"`
	Path        string         `json:"path"`
	Size        uint64         `json:"size"`
	IsDir       bool           `json:"isDir"`
	IsAggregate bool           `json:"isAggregate,omitempty"`
	Children    []DiskTreeNode `json:"children,omitempty"`
}

// DiskTreeResult 远程挂载点目录树扫描结果。
type DiskTreeResult struct {
	Root       DiskTreeNode `json:"root"`
	Incomplete bool         `json:"incomplete"`
	Message    string       `json:"message,omitempty"`
	ElapsedMs  int64        `json:"elapsedMs"`
}
