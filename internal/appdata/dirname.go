// Package appdata 定义应用在 UserConfigDir 下的数据目录名，并负责旧目录一次性迁移。
package appdata

import (
	"fmt"
	"os"
	"path/filepath"
)

// DirName 是 ~/Library/Application Support（及各平台等价路径）下的应用数据目录。
const DirName = "Andrew"

// LegacyDirName 是更名之前的数据目录；启动时迁到 DirName 后删除。
const LegacyDirName = "ServerPanel"

// Path 返回 UserConfigDir 下本应用数据目录的绝对路径。
func Path() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, DirName), nil
}

// MigrateLegacy 若尚无 Andrew 目录且仍有 ServerPanel，则整目录改名迁过去。
// Andrew 已存在时不再碰旧目录（避免覆盖新数据）。
func MigrateLegacy() error {
	base, err := os.UserConfigDir()
	if err != nil {
		return err
	}
	next := filepath.Join(base, DirName)
	if _, err := os.Stat(next); err == nil {
		return nil
	} else if !os.IsNotExist(err) {
		return err
	}
	legacy := filepath.Join(base, LegacyDirName)
	if _, err := os.Stat(legacy); err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	if err := os.Rename(legacy, next); err != nil {
		return fmt.Errorf("迁移应用数据 %s → %s：%w", LegacyDirName, DirName, err)
	}
	return nil
}
