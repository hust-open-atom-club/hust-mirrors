# Hust Mirror CI/CD

## Crontab configuration

Use `crontab -e` to configure crontab.

```text
0 4 * * * PATH=/path/to/nodejs-bin:$PATH /path/to/ci/update-pages.sh /path/to/mirror-src /path/to/mirror-srv-dir
*/30 * * * * /path/to/ci/gen-releases.py /path/to/mirror-data1 [/path/to/mirror-data2 ...] path/to/mirror-srv-dir/releases.json
0 4 * * * path/to/ci/update-cli-tool.sh /path/to/mirror-cli-src /path/to/mirror-srv-dir/get
```

### Substitution

Replace all path begin with /path/to to real absolute path.

For releases.json, pass mirror roots in priority order. When a path appears in multiple roots, the first root supplies the file and its modification time. Entries limited by take are sorted by newest file first, with equal times ordered by path. If configuration sections select the same path, the first section that emits it wins.
