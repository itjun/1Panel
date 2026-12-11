package app

import (
	"context"
	"fmt"
	"os"
	"strings"
	"time"

	"diteng-pannel/internal/appstore"
	"diteng-pannel/internal/sshd"

	"github.com/pkg/sftp"
)

// AppStore 远程主机应用商店服务。
type AppStore App

// AppStoreCategory 分类（前端绑定）。
type AppStoreCategory struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

// AppStoreVersionView 可选版本（含探测结果）。
type AppStoreVersionView struct {
	ID        string `json:"id"`
	Label     string `json:"label"`
	Package   string `json:"package,omitempty"`
	Default   bool   `json:"default,omitempty"`
	Installed string `json:"installed"` // installed | missing | unknown
	Version   string `json:"version,omitempty"`
}

// AppStoreMethodView 对前端暴露的安装方式（含探测结果）。
type AppStoreMethodView struct {
	ID            string                `json:"id"`
	Label         string                `json:"label"`
	NeedsRoot     bool                  `json:"needsRoot"`
	Note          string                `json:"note,omitempty"`
	Requires      []string              `json:"requires,omitempty"`
	Channel       string                `json:"channel,omitempty"`
	Packages      string                `json:"packages,omitempty"`
	InstallPath   string                `json:"installPath,omitempty"`
	TargetVersion string                `json:"targetVersion,omitempty"`
	Version       string                `json:"version,omitempty"` // 主机探测到的已装版本摘要
	Available     bool                  `json:"available"`
	Installed     string                `json:"installed"` // installed | missing | unknown
	CanUninstall  bool                  `json:"canUninstall"`
	Versions      []AppStoreVersionView `json:"versions,omitempty"`
}

// AppStoreItemView 组件列表项。
type AppStoreItemView struct {
	ID               string               `json:"id"`
	Name             string               `json:"name"`
	Category         string               `json:"category"`
	Summary          string               `json:"summary"`
	Description      string               `json:"description,omitempty"`
	Features         []string             `json:"features,omitempty"`
	License          string               `json:"license,omitempty"`
	Website          string               `json:"website,omitempty"`
	Installed        string               `json:"installed"` // installed | missing | unknown
	InstalledMethods []string             `json:"installedMethods,omitempty"` // 当前已探测到的方式 label，如 ["APT 源"]
	InstalledVersion string               `json:"installedVersion,omitempty"` // 优先展示的已装版本摘要
	Methods          []AppStoreMethodView `json:"methods"`
}

// AppStoreListResult 列表结果。
type AppStoreListResult struct {
	Host         string              `json:"host"`
	OS           string              `json:"os"`
	Arch         string              `json:"arch"`
	Supported    bool                `json:"supported"`
	Unsupported  string              `json:"unsupported,omitempty"`
	Categories   []AppStoreCategory  `json:"categories"`
	Items        []AppStoreItemView  `json:"items"`
}

// AppStorePreview 安装 / 卸载预览。
type AppStorePreview struct {
	Host         string `json:"host"`
	ItemID       string `json:"itemId"`
	ItemName     string `json:"itemName"`
	MethodID     string `json:"methodId"`
	MethodLabel  string `json:"methodLabel"`
	VersionID    string `json:"versionId,omitempty"`
	VersionLabel string `json:"versionLabel,omitempty"`
	Action       string `json:"action"` // install | uninstall
	NeedsRoot    bool   `json:"needsRoot"`
	Command      string `json:"command"`
	Note         string `json:"note,omitempty"`
}

// AppStoreInstallEvent 安装 / 卸载进度（事件名 appstore-install-progress）。
type AppStoreInstallEvent struct {
	Host   string `json:"host"`
	ItemID string `json:"itemId"`
	Method string `json:"method"`
	Action string `json:"action,omitempty"` // install | uninstall
	Step   string `json:"step"`             // prepare | upload | run | line | done | error | cancel
	Text   string `json:"text,omitempty"`
}

type appstoreJob struct {
	cancel context.CancelFunc
}

func shellQuoteAppstore(s string) string {
	return "'" + strings.ReplaceAll(s, "'", `'"'"'`) + "'"
}

func (s *AppStore) emitProgress(ev AppStoreInstallEvent) {
	if s.app != nil {
		s.app.Event.Emit("appstore-install-progress", ev)
	}
}

func (s *AppStore) probeHostIdentity(host string, opt sshd.ConnectOption) (osID, arch string, err error) {
	out, err := s.sshMgr.Run(host, opt, `sh -c '. /etc/os-release 2>/dev/null; printf "OS=%s\nARCH=%s\n" "$ID" "$(uname -m)"'`, sshd.RunOptions{Timeout: 20 * time.Second})
	if err != nil {
		return "", "", err
	}
	for _, line := range strings.Split(string(out), "\n") {
		if k, v, ok := strings.Cut(line, "="); ok {
			switch k {
			case "OS":
				osID = strings.TrimSpace(v)
			case "ARCH":
				arch = strings.TrimSpace(v)
			}
		}
	}
	if osID == "" || arch == "" {
		return "", "", fmt.Errorf("无法识别发行版或架构")
	}
	return osID, arch, nil
}

type methodProbeResult struct {
	status     map[string]string // itemID/methodID → installed|missing|unknown
	version    map[string]string // itemID/methodID → version text
	verStatus  map[string]string // itemID/methodID/versionID → installed|missing|unknown
	verVersion map[string]string // itemID/methodID/versionID → package version text
}

// detectMethodStatuses 探测安装态；已安装时顺带跑 versionCmd；有 versions 时逐版本探测。
func (s *AppStore) detectMethodStatuses(host string, opt sshd.ConnectOption, items []appstore.Item, methods map[string][]appstore.Method) methodProbeResult {
	var b strings.Builder
	b.WriteString("set +e\n")
	keys := make([]string, 0)
	verKeys := make([]string, 0)
	for _, it := range items {
		for _, m := range methods[it.ID] {
			d := strings.TrimSpace(m.Detect)
			if d == "" {
				continue
			}
			key := it.ID + "/" + string(m.ID)
			keys = append(keys, key)
			fmt.Fprintf(&b, "if %s; then\n", d)
			fmt.Fprintf(&b, "  echo DETECT %s %s installed\n", it.ID, m.ID)
			vc := strings.TrimSpace(m.VersionCmd)
			if vc != "" {
				fmt.Fprintf(&b, "  __v=$(%s)\n", vc)
				fmt.Fprintf(&b, "  echo VERSION %s %s $__v\n", it.ID, m.ID)
			}
			fmt.Fprintf(&b, "else\n  echo DETECT %s %s missing\nfi\n", it.ID, m.ID)
			for _, v := range m.Versions {
				vk := key + "/" + v.ID
				detect := strings.TrimSpace(v.Detect)
				pkg := strings.TrimSpace(v.Package)
				if detect != "" {
					verKeys = append(verKeys, vk)
					fmt.Fprintf(&b, "if %s; then\n", detect)
					fmt.Fprintf(&b, "  echo DETECTVER %s %s %s installed\n", it.ID, m.ID, v.ID)
					fmt.Fprintf(&b, "else\n  echo DETECTVER %s %s %s missing\nfi\n", it.ID, m.ID, v.ID)
					continue
				}
				if pkg == "" || strings.ContainsAny(pkg, " \t\r\n'\"`$\\|&;<>(){}") {
					continue
				}
				verKeys = append(verKeys, vk)
				fmt.Fprintf(&b, "if dpkg-query -W -f='${Status}' %s 2>/dev/null | grep -q 'install ok installed'; then\n", pkg)
				fmt.Fprintf(&b, "  echo DETECTVER %s %s %s installed\n", it.ID, m.ID, v.ID)
				fmt.Fprintf(&b, "  echo VERSIONVER %s %s %s $(dpkg-query -W -f='${Version}' %s 2>/dev/null)\n", it.ID, m.ID, v.ID, pkg)
				fmt.Fprintf(&b, "else\n  echo DETECTVER %s %s %s missing\nfi\n", it.ID, m.ID, v.ID)
			}
		}
	}
	result := methodProbeResult{
		status:     map[string]string{},
		version:    map[string]string{},
		verStatus:  map[string]string{},
		verVersion: map[string]string{},
	}
	for _, k := range keys {
		result.status[k] = "unknown"
	}
	for _, k := range verKeys {
		result.verStatus[k] = "unknown"
	}
	if len(keys) == 0 {
		return result
	}
	out, err := s.sshMgr.Run(host, opt, "sh -c "+shellQuoteAppstore(b.String()), sshd.RunOptions{Timeout: 120 * time.Second})
	if err != nil {
		return result
	}
	for _, line := range strings.Split(string(out), "\n") {
		line = strings.TrimSpace(line)
		parts := strings.Fields(line)
		if len(parts) >= 4 && parts[0] == "DETECT" {
			result.status[parts[1]+"/"+parts[2]] = parts[3]
			continue
		}
		if len(parts) >= 4 && parts[0] == "VERSION" {
			ver := strings.TrimSpace(strings.TrimPrefix(line, "VERSION "+parts[1]+" "+parts[2]+" "))
			if ver != "" {
				result.version[parts[1]+"/"+parts[2]] = ver
			}
			continue
		}
		if len(parts) >= 5 && parts[0] == "DETECTVER" {
			result.verStatus[parts[1]+"/"+parts[2]+"/"+parts[3]] = parts[4]
			continue
		}
		if len(parts) >= 5 && parts[0] == "VERSIONVER" {
			ver := strings.TrimSpace(strings.TrimPrefix(line, "VERSIONVER "+parts[1]+" "+parts[2]+" "+parts[3]+" "))
			if ver != "" {
				result.verVersion[parts[1]+"/"+parts[2]+"/"+parts[3]] = ver
			}
		}
	}
	return result
}

// ListItems 列出对当前主机可用的商店组件。
func (s *AppStore) ListItems(host string) (AppStoreListResult, error) {
	host = strings.TrimSpace(host)
	empty := AppStoreListResult{Host: host}
	if host == "" {
		return empty, fmt.Errorf("主机名不能为空")
	}
	cat, err := appstore.Default()
	if err != nil {
		return empty, err
	}
	opt, err := (*App)(s).connectOptionFor(host)
	if err != nil {
		return empty, err
	}
	osID, arch, err := s.probeHostIdentity(host, opt)
	if err != nil {
		return empty, err
	}
	result := AppStoreListResult{
		Host: host,
		OS:   osID,
		Arch: arch,
	}
	for _, c := range cat.Categories {
		result.Categories = append(result.Categories, AppStoreCategory{ID: c.ID, Label: c.Label})
	}
	if !appstore.IsDebianFamily(osID) {
		result.Supported = false
		result.Unsupported = fmt.Sprintf("当前仅支持 Debian/Ubuntu，本机为 %s", osID)
		return result, nil
	}
	result.Supported = true

	filteredMethods := map[string][]appstore.Method{}
	for _, it := range cat.Items {
		filteredMethods[it.ID] = appstore.FilterItemMethods(it, osID, arch)
	}
	probe := s.detectMethodStatuses(host, opt, cat.Items, filteredMethods)

	for _, it := range cat.Items {
		ms := filteredMethods[it.ID]
		if len(ms) == 0 {
			continue
		}
		view := AppStoreItemView{
			ID:          it.ID,
			Name:        it.Name,
			Category:    it.Category,
			Summary:     it.Summary,
			Description: it.Description,
			Features:    append([]string{}, it.Features...),
			License:     it.License,
			Website:     it.Website,
		}
		anyInstalled := false
		anyKnown := false
		for _, m := range ms {
			key := it.ID + "/" + string(m.ID)
			st := probe.status[key]
			if st == "" {
				st = "unknown"
			}
			if st != "unknown" {
				anyKnown = true
			}
			ver := ""
			if st == "installed" {
				anyInstalled = true
				view.InstalledMethods = append(view.InstalledMethods, m.Label)
				ver = probe.version[key]
				if ver != "" && view.InstalledVersion == "" {
					view.InstalledVersion = ver
				}
			}
			mv := AppStoreMethodView{
				ID:            string(m.ID),
				Label:         m.Label,
				NeedsRoot:     m.NeedsRoot,
				Note:          m.Note,
				Requires:      append([]string{}, m.Requires...),
				Channel:       m.Channel,
				Packages:      m.Packages,
				InstallPath:   m.InstallPath,
				TargetVersion: m.TargetVersion,
				Version:       ver,
				Available:     true,
				Installed:     st,
				CanUninstall:  strings.TrimSpace(m.Uninstall) != "",
			}
			installedVerLabels := make([]string, 0)
			for _, vo := range m.Versions {
				vk := key + "/" + vo.ID
				vst := probe.verStatus[vk]
				if vst == "" {
					vst = "unknown"
				}
				vv := AppStoreVersionView{
					ID:        vo.ID,
					Label:     vo.Label,
					Package:   vo.Package,
					Default:   vo.Default,
					Installed: vst,
					Version:   probe.verVersion[vk],
				}
				if vst == "installed" {
					installedVerLabels = append(installedVerLabels, vo.Label)
				}
				mv.Versions = append(mv.Versions, vv)
			}
			if len(installedVerLabels) > 0 {
				mv.Version = strings.Join(installedVerLabels, "、")
				if view.InstalledVersion == "" {
					view.InstalledVersion = mv.Version
				}
			}
			view.Methods = append(view.Methods, mv)
		}
		if anyInstalled {
			view.Installed = "installed"
		} else if anyKnown {
			view.Installed = "missing"
		} else {
			view.Installed = "unknown"
		}
		result.Items = append(result.Items, view)
	}
	return result, nil
}

// PreviewInstall 返回安装命令预览。versionID 在方法声明了 versions 时必填。
func (s *AppStore) PreviewInstall(host, itemID, methodID, versionID string) (AppStorePreview, error) {
	return s.previewAction(host, itemID, methodID, versionID, "install")
}

// PreviewUninstall 返回卸载命令预览。versionID 在方法声明了 versions 时必填。
func (s *AppStore) PreviewUninstall(host, itemID, methodID, versionID string) (AppStorePreview, error) {
	return s.previewAction(host, itemID, methodID, versionID, "uninstall")
}

func (s *AppStore) previewAction(host, itemID, methodID, versionID, action string) (AppStorePreview, error) {
	host = strings.TrimSpace(host)
	itemID = strings.TrimSpace(itemID)
	methodID = strings.TrimSpace(methodID)
	versionID = strings.TrimSpace(versionID)
	prev := AppStorePreview{Host: host, ItemID: itemID, MethodID: methodID, VersionID: versionID, Action: action}
	cat, err := appstore.Default()
	if err != nil {
		return prev, err
	}
	it, m, err := cat.FindMethod(itemID, appstore.MethodID(methodID))
	if err != nil {
		return prev, err
	}
	verOpt, err := resolveAppstoreVersion(m, versionID, action)
	if err != nil {
		return prev, err
	}
	if verOpt != nil {
		prev.VersionID = verOpt.ID
		prev.VersionLabel = verOpt.Label
	}
	scriptPath := m.Script
	if action == "uninstall" {
		if strings.TrimSpace(m.Uninstall) == "" {
			return prev, fmt.Errorf("该安装方式暂不支持卸载")
		}
		scriptPath = m.Uninstall
	}
	script, err := cat.ScriptBytes(scriptPath)
	if err != nil {
		return prev, err
	}
	script = withAppstoreVersionEnv(script, prev.VersionID)
	opt, err := (*App)(s).connectOptionFor(host)
	if err != nil {
		return prev, err
	}
	osID, arch, err := s.probeHostIdentity(host, opt)
	if err != nil {
		return prev, err
	}
	if !appstore.IsDebianFamily(osID) {
		return prev, fmt.Errorf("当前仅支持 Debian/Ubuntu")
	}
	if !appstore.MethodAvailable(*m, osID, arch) {
		return prev, fmt.Errorf("该安装方式不适用于 %s/%s", osID, arch)
	}
	if action == "install" {
		for _, req := range m.Requires {
			if req == "docker" {
				out, _ := s.sshMgr.Run(host, opt, "command -v docker >/dev/null 2>&1 && echo ok", sshd.RunOptions{Timeout: 15 * time.Second})
				if !strings.Contains(string(out), "ok") {
					return prev, fmt.Errorf("需要先安装 Docker 引擎")
				}
			}
		}
	}
	prev.ItemName = it.Name
	prev.MethodLabel = m.Label
	if prev.VersionLabel != "" {
		prev.MethodLabel = m.Label + " · " + prev.VersionLabel
	}
	prev.NeedsRoot = m.NeedsRoot
	prev.Note = m.Note
	prev.Command = buildPreviewCommand(m.NeedsRoot, string(script))
	return prev, nil
}

func buildPreviewCommand(needsRoot bool, script string) string {
	body := strings.TrimSpace(script)
	if needsRoot {
		return "# 需要 root / sudo\n# 面板确认后将上传脚本并以 root 执行；也可复制到终端：\nsudo sh <<'1PANEL_APPSTORE'\n" + body + "\n1PANEL_APPSTORE\n"
	}
	return "# 当前用户执行\nsh <<'1PANEL_APPSTORE'\n" + body + "\n1PANEL_APPSTORE\n"
}

func resolveAppstoreVersion(m *appstore.Method, versionID, action string) (*appstore.VersionOption, error) {
	if !m.RequiresVersion() {
		if strings.TrimSpace(versionID) != "" {
			return nil, fmt.Errorf("该安装方式不支持选择版本")
		}
		return nil, nil
	}
	if strings.TrimSpace(versionID) == "" {
		if action == "uninstall" {
			return nil, fmt.Errorf("请选择要卸载的版本")
		}
		return nil, fmt.Errorf("请选择要安装的版本")
	}
	return m.FindVersion(versionID)
}

func withAppstoreVersionEnv(script []byte, versionID string) []byte {
	versionID = strings.TrimSpace(versionID)
	if versionID == "" {
		return script
	}
	if strings.ContainsAny(versionID, " \t\r\n'\"`$\\|&;<>(){}") {
		return script
	}
	prefix := []byte("APPSTORE_VERSION=" + versionID + "\nexport APPSTORE_VERSION\n")
	out := make([]byte, 0, len(prefix)+len(script))
	out = append(out, prefix...)
	out = append(out, script...)
	return out
}

// StartInstall 异步开始安装；进度经 appstore-install-progress 推送。
func (s *AppStore) StartInstall(host, itemID, methodID, versionID string) error {
	return s.startAction(host, itemID, methodID, versionID, "install")
}

// StartUninstall 异步开始卸载；进度经 appstore-install-progress 推送。
func (s *AppStore) StartUninstall(host, itemID, methodID, versionID string) error {
	return s.startAction(host, itemID, methodID, versionID, "uninstall")
}

func (s *AppStore) startAction(host, itemID, methodID, versionID, action string) error {
	host = strings.TrimSpace(host)
	itemID = strings.TrimSpace(itemID)
	methodID = strings.TrimSpace(methodID)
	versionID = strings.TrimSpace(versionID)
	if host == "" || itemID == "" || methodID == "" {
		return fmt.Errorf("参数不完整")
	}
	if action != "install" && action != "uninstall" {
		return fmt.Errorf("未知操作: %s", action)
	}
	a := (*App)(s)
	a.appstoreMu.Lock()
	if a.appstoreJobs == nil {
		a.appstoreJobs = make(map[string]*appstoreJob)
	}
	if _, busy := a.appstoreJobs[host]; busy {
		a.appstoreMu.Unlock()
		return fmt.Errorf("该主机已有安装或卸载任务进行中")
	}
	ctx, cancel := context.WithCancel(context.Background())
	a.appstoreJobs[host] = &appstoreJob{cancel: cancel}
	a.appstoreMu.Unlock()

	go func() {
		defer func() {
			a.appstoreMu.Lock()
			delete(a.appstoreJobs, host)
			a.appstoreMu.Unlock()
			cancel()
		}()
		s.runAction(ctx, host, itemID, methodID, versionID, action)
	}()
	return nil
}

// CancelInstall 取消该主机进行中的安装 / 卸载。
func (s *AppStore) CancelInstall(host string) error {
	host = strings.TrimSpace(host)
	a := (*App)(s)
	a.appstoreMu.Lock()
	job := a.appstoreJobs[host]
	a.appstoreMu.Unlock()
	if job == nil {
		return fmt.Errorf("没有进行中的任务")
	}
	job.cancel()
	s.emitProgress(AppStoreInstallEvent{Host: host, Step: "cancel", Text: "正在取消…"})
	return nil
}

func (s *AppStore) runAction(ctx context.Context, host, itemID, methodID, versionID, action string) {
	emit := func(step, text string) {
		s.emitProgress(AppStoreInstallEvent{
			Host: host, ItemID: itemID, Method: methodID, Action: action, Step: step, Text: text,
		})
	}
	fail := func(err error) {
		emit("error", err.Error())
	}
	verb := "安装"
	if action == "uninstall" {
		verb = "卸载"
	}

	cat, err := appstore.Default()
	if err != nil {
		fail(err)
		return
	}
	_, m, err := cat.FindMethod(itemID, appstore.MethodID(methodID))
	if err != nil {
		fail(err)
		return
	}
	verOpt, err := resolveAppstoreVersion(m, versionID, action)
	if err != nil {
		fail(err)
		return
	}
	resolvedVersion := ""
	if verOpt != nil {
		resolvedVersion = verOpt.ID
	}
	scriptPath := m.Script
	if action == "uninstall" {
		if strings.TrimSpace(m.Uninstall) == "" {
			fail(fmt.Errorf("该安装方式暂不支持卸载"))
			return
		}
		scriptPath = m.Uninstall
	}
	script, err := cat.ScriptBytes(scriptPath)
	if err != nil {
		fail(err)
		return
	}
	script = withAppstoreVersionEnv(script, resolvedVersion)
	opt, err := (*App)(s).connectOptionFor(host)
	if err != nil {
		fail(err)
		return
	}

	emit("prepare", "检查主机环境")
	osID, arch, err := s.probeHostIdentity(host, opt)
	if err != nil {
		fail(err)
		return
	}
	if !appstore.IsDebianFamily(osID) {
		fail(fmt.Errorf("当前仅支持 Debian/Ubuntu"))
		return
	}
	if !appstore.MethodAvailable(*m, osID, arch) {
		fail(fmt.Errorf("该安装方式不适用于 %s/%s", osID, arch))
		return
	}
	if action == "install" {
		for _, req := range m.Requires {
			if req == "docker" {
				out, _ := s.sshMgr.Run(host, opt, "command -v docker >/dev/null 2>&1 && echo ok", sshd.RunOptions{Timeout: 15 * time.Second})
				if !strings.Contains(string(out), "ok") {
					fail(fmt.Errorf("需要先安装 Docker 引擎"))
					return
				}
			}
		}
	}
	if ctx.Err() != nil {
		emit("cancel", "已取消")
		return
	}

	emit("upload", "上传"+verb+"脚本")
	remotePath, err := s.uploadScript(host, opt, script)
	if err != nil {
		fail(err)
		return
	}
	defer func() {
		_, _ = s.sshMgr.Run(host, opt, "rm -f -- "+shellQuoteAppstore(remotePath), sshd.RunOptions{Timeout: 15 * time.Second})
	}()

	emit("run", "开始执行"+verb+"脚本")
	runCmd := "sh " + shellQuoteAppstore(remotePath)
	onLine := func(line string) {
		emit("line", line)
	}
	var runErr error
	if m.NeedsRoot {
		runErr = s.sshMgr.RunStreamAsRoot(ctx, host, opt, runCmd, onLine)
	} else {
		runErr = s.sshMgr.RunStream(ctx, host, opt, runCmd, onLine)
	}
	if ctx.Err() != nil {
		emit("cancel", "已取消")
		return
	}
	if runErr != nil {
		fail(runErr)
		return
	}
	emit("done", verb+"完成")
}

func (s *AppStore) uploadScript(host string, opt sshd.ConnectOption, script []byte) (string, error) {
	client, err := s.sshMgr.GetClient(host, opt)
	if err != nil {
		return "", fmt.Errorf("连接失败: %w", err)
	}
	out, err := s.sshMgr.Run(host, opt, "mktemp /tmp/.1panel-appstore.XXXXXXXX", sshd.RunOptions{Timeout: 15 * time.Second})
	if err != nil {
		return "", fmt.Errorf("创建临时脚本失败: %w", err)
	}
	remotePath := strings.TrimSpace(string(out))
	if !strings.HasPrefix(remotePath, "/tmp/.1panel-appstore.") || strings.ContainsAny(remotePath, "\r\n") {
		return "", fmt.Errorf("远程临时路径异常")
	}
	sc, err := sftp.NewClient(client)
	if err != nil {
		_, _ = s.sshMgr.Run(host, opt, "rm -f -- "+shellQuoteAppstore(remotePath))
		return "", fmt.Errorf("SFTP 会话失败: %w", err)
	}
	defer sc.Close()
	f, err := sc.OpenFile(remotePath, os.O_WRONLY|os.O_TRUNC)
	if err != nil {
		_, _ = s.sshMgr.Run(host, opt, "rm -f -- "+shellQuoteAppstore(remotePath))
		return "", fmt.Errorf("打开远程文件失败: %w", err)
	}
	if _, err := f.Write(script); err != nil {
		f.Close()
		_, _ = s.sshMgr.Run(host, opt, "rm -f -- "+shellQuoteAppstore(remotePath))
		return "", fmt.Errorf("写入脚本失败: %w", err)
	}
	if err := f.Close(); err != nil {
		_, _ = s.sshMgr.Run(host, opt, "rm -f -- "+shellQuoteAppstore(remotePath))
		return "", fmt.Errorf("关闭脚本失败: %w", err)
	}
	_, _ = s.sshMgr.Run(host, opt, "chmod 700 -- "+shellQuoteAppstore(remotePath), sshd.RunOptions{Timeout: 10 * time.Second})
	return remotePath, nil
}
