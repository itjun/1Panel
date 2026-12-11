package sshd

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"strings"

	"golang.org/x/crypto/ssh"
)

// RunStream 在远端执行长命令，stdout 每读到一行就回调 onLine（不含换行）；stderr 收集后随错误返回。
// ctx 取消时先发 SIGTERM 再关闭 session（OpenSSH 服务端常忽略 signal，关闭通道会让远端进程收到 SIGHUP）。
// 复用 Manager 的长连接，但每次独占一个 session，不影响同主机的终端与采集。
func (m *Manager) RunStream(ctx context.Context, host string, opt ConnectOption, cmd string, onLine func(string)) error {
	return m.runStream(ctx, host, opt, cmd, "", onLine)
}

// RunStreamAsRoot 以 root 流式执行脚本（语义同 RunAsRoot：root / sudo -n / sudo -S）。
func (m *Manager) RunStreamAsRoot(ctx context.Context, host string, opt ConnectOption, script string, onLine func(string)) error {
	stdin := ""
	if opt.Password != "" {
		stdin = opt.Password + "\n"
	}
	err := m.runStream(ctx, host, opt, rootWrap(script), stdin, onLine)
	if err != nil && isSudoDenied(err.Error()) {
		return fmt.Errorf("%w：当前用户 %s 无法提权，请为其配置免密 sudo（NOPASSWD），或在主机设置里填写该用户密码，或改用 root 登录；也可复制命令到终端自行执行", ErrNoRoot, opt.User)
	}
	return err
}

func (m *Manager) runStream(ctx context.Context, host string, opt ConnectOption, cmd, stdin string, onLine func(string)) error {
	client, err := m.Get(host, opt)
	if err != nil {
		return err
	}
	session, err := client.NewSession()
	if err != nil {
		m.mu.Lock()
		if e, ok := m.conns[host]; ok && e.client == client {
			delete(m.conns, host)
		}
		m.mu.Unlock()
		client, err = m.Get(host, opt)
		if err != nil {
			return err
		}
		if session, err = client.NewSession(); err != nil {
			return fmt.Errorf("创建 SSH 会话失败: %w", err)
		}
	}
	defer session.Close()

	stdout, err := session.StdoutPipe()
	if err != nil {
		return err
	}
	stderrPipe, err := session.StderrPipe()
	if err != nil {
		return err
	}
	if stdin != "" {
		session.Stdin = strings.NewReader(stdin)
	}
	if err := session.Start(cmd); err != nil {
		return err
	}

	stop := make(chan struct{})
	defer close(stop)
	go func() {
		select {
		case <-ctx.Done():
			_ = session.Signal(ssh.SIGTERM)
			_ = session.Close()
		case <-stop:
		}
	}()

	// stdout / stderr 都按行推给回调，安装日志才完整（apt 大量输出在 stderr）
	var stderrTail strings.Builder
	errCh := make(chan error, 2)
	scan := func(r io.Reader, keepTail bool) {
		sc := bufio.NewScanner(r)
		sc.Buffer(make([]byte, 64*1024), 4*1024*1024)
		for sc.Scan() {
			line := sc.Text()
			if onLine != nil {
				onLine(line)
			}
			if keepTail {
				if stderrTail.Len() < 16*1024 {
					stderrTail.WriteString(line)
					stderrTail.WriteByte('\n')
				}
			}
		}
		errCh <- sc.Err()
	}
	go scan(stdout, false)
	go scan(stderrPipe, true)
	scanErr1 := <-errCh
	scanErr2 := <-errCh
	waitErr := session.Wait()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if scanErr1 != nil {
		return scanErr1
	}
	if scanErr2 != nil {
		return scanErr2
	}
	if waitErr != nil {
		if msg := strings.TrimSpace(stderrTail.String()); msg != "" {
			return fmt.Errorf("%w: %s", waitErr, msg)
		}
		return waitErr
	}
	return nil
}

type limitedWriter struct {
	w    io.Writer
	left int
}

func (l *limitedWriter) Write(p []byte) (int, error) {
	n := len(p)
	if l.left > 0 {
		if len(p) > l.left {
			p = p[:l.left]
		}
		l.left -= len(p)
		_, _ = l.w.Write(p)
	}
	return n, nil
}
