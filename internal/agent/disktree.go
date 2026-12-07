package agent

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
	"time"

	"diteng-pannel/internal/monitor"
)

const (
	diskTreeDefaultDepth    = 6
	diskTreeDefaultChildren = 48
	diskTreeMaxNodes        = 8_000
	diskTreeKeepFiles       = 12
	diskTreeTimeout         = 120 * time.Second
)

func (s *Server) handleDiskTree(w http.ResponseWriter, r *http.Request) {
	if !s.isScanning.CompareAndSwap(false, true) {
		writeErr(w, http.StatusConflict, "已有磁盘扫描正在运行，请稍后重试")
		return
	}
	defer s.isScanning.Store(false)

	root := r.URL.Query().Get("root")
	if root == "" {
		root = "/"
	}
	maxDepth := queryInt(r.URL.Query(), "maxDepth", diskTreeDefaultDepth)
	maxChildren := queryInt(r.URL.Query(), "maxChildren", diskTreeDefaultChildren)
	ctx, cancel := context.WithTimeout(r.Context(), diskTreeTimeout)
	defer cancel()
	result, err := scanDiskTree(ctx, root, maxDepth, maxChildren)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func scanDiskTree(ctx context.Context, root string, maxDepth, maxChildren int) (monitor.DiskTreeResult, error) {
	start := time.Now()
	result := monitor.DiskTreeResult{}
	if !filepath.IsAbs(root) {
		return result, fmt.Errorf("扫描路径必须是绝对路径")
	}
	root = filepath.Clean(root)
	info, err := os.Lstat(root)
	if err != nil {
		return result, fmt.Errorf("无法读取扫描目录: %w", err)
	}
	if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return result, fmt.Errorf("扫描路径必须是目录，不能是符号链接")
	}
	if maxDepth <= 0 {
		maxDepth = diskTreeDefaultDepth
	}
	if maxDepth > 10 {
		maxDepth = 10
	}
	if maxChildren <= 0 {
		maxChildren = diskTreeDefaultChildren
	}
	if maxChildren > 100 {
		maxChildren = 100
	}

	dev := info.Sys().(*syscall.Stat_t).Dev
	nodes := 0
	markIncomplete := func(msg string) {
		result.Incomplete = true
		if result.Message == "" {
			result.Message = msg
		}
	}

	var walk func(path, name string, depth int) monitor.DiskTreeNode
	walk = func(path, name string, depth int) monitor.DiskTreeNode {
		node := monitor.DiskTreeNode{Name: name, Path: path, IsDir: true}
		if ctx.Err() != nil {
			markIncomplete("扫描已取消或超时")
			return node
		}
		if nodes >= diskTreeMaxNodes {
			markIncomplete("节点数达到上限，结果可能不完整")
			return node
		}
		nodes++

		switch path {
		case "/proc", "/sys", "/dev", "/run", "/snap":
			return node
		}

		entries, err := os.ReadDir(path)
		if err != nil {
			if isDiskTreePermErr(err) {
				markIncomplete("部分目录无权限，已跳过")
			}
			return node
		}

		var children []monitor.DiskTreeNode
		var smallFiles uint64
		var smallCount int
		fileKept := 0

		for _, ent := range entries {
			if ctx.Err() != nil {
				markIncomplete("扫描已取消或超时")
				break
			}
			n := ent.Name()
			if n == "." || n == ".." {
				continue
			}
			full := filepath.Join(path, n)
			fi, err := ent.Info()
			if err != nil {
				continue
			}
			if fi.Mode()&os.ModeSymlink != 0 {
				continue
			}
			st, ok := fi.Sys().(*syscall.Stat_t)
			if ok && st.Dev != dev {
				continue
			}
			if ent.IsDir() {
				if depth >= maxDepth {
					// 到达深度上限：不再下钻，目录大小记 0（incomplete）
					markIncomplete("已达扫描深度上限")
					children = append(children, monitor.DiskTreeNode{Name: n, Path: full, IsDir: true})
					continue
				}
				children = append(children, walk(full, n, depth+1))
				continue
			}
			sz := diskTreeSize(fi)
			if sz == 0 {
				continue
			}
			if fileKept >= diskTreeKeepFiles && sz < 256*1024 {
				smallFiles += sz
				smallCount++
				continue
			}
			fileKept++
			children = append(children, monitor.DiskTreeNode{
				Name:  n,
				Path:  full,
				Size:  sz,
				IsDir: false,
			})
		}

		if smallCount > 0 {
			children = append(children, monitor.DiskTreeNode{
				Name:        fmt.Sprintf("%d 个小文件", smallCount),
				Size:        smallFiles,
				IsDir:       true,
				IsAggregate: true,
			})
		}

		sort.Slice(children, func(i, j int) bool {
			if children[i].Size != children[j].Size {
				return children[i].Size > children[j].Size
			}
			return children[i].Name < children[j].Name
		})

		if len(children) > maxChildren {
			rest := children[maxChildren:]
			children = children[:maxChildren]
			var restSize uint64
			for _, r := range rest {
				restSize += r.Size
			}
			children = append(children, monitor.DiskTreeNode{
				Name:        fmt.Sprintf("其余 %d 项", len(rest)),
				Size:        restSize,
				IsDir:       true,
				IsAggregate: true,
			})
		}

		var total uint64
		for _, c := range children {
			total += c.Size
		}
		node.Size = total
		node.Children = children
		return node
	}

	display := root
	if root != "/" {
		display = filepath.Base(root)
	}
	result.Root = walk(root, display, 1)
	if root == "/" {
		result.Root.Name = "/"
	}
	result.ElapsedMs = time.Since(start).Milliseconds()
	return result, nil
}

func diskTreeSize(info os.FileInfo) uint64 {
	st, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return uint64(info.Size())
	}
	if st.Blocks > 0 {
		return uint64(st.Blocks) * 512
	}
	if info.Size() > 0 {
		return uint64(info.Size())
	}
	return 0
}

func isDiskTreePermErr(err error) bool {
	if err == nil {
		return false
	}
	if os.IsPermission(err) {
		return true
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "permission") || strings.Contains(msg, "denied")
}
