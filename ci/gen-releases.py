#!/bin/env python3
# Usage: gen-releases.py <mirror_dir1> <mirror_dir2> ... <output_file>

from configparser import ConfigParser
from glob import glob
import json
import os
from pathlib import Path
import re
import stat
import sys
from tempfile import NamedTemporaryFile


def collect_releases(config, mirror_dirs):
    result = []
    published_paths = set()

    for section in config.sections():
        options = config[section]
        release_name = options.get("name", section)
        expression = re.compile(options["exp"])
        groups = {
            field: options.getint(field)
            for field in ("release", "version", "variant")
            if field in options
        }
        take = options.getint("take", -1)
        if take < -1:
            raise ValueError(f"{section}: take must be -1 or non-negative")
        for field, index in groups.items():
            if not 0 <= index <= expression.groups:
                raise ValueError(f"{section}: invalid capture group for {field}: {index}")
        description = options.get("description")
        print(f"Generating {release_name} with {expression.pattern}", file=sys.stderr)

        # The first mirror root wins for a relative download path.
        matches = {}
        for mirror_dir in mirror_dirs:
            for path in glob(options["path"], root_dir=mirror_dir, recursive=True):
                relative_path = Path(path).as_posix()
                if relative_path in matches or relative_path in published_paths:
                    continue
                match = expression.match(relative_path)
                if not match:
                    continue
                try:
                    modified_at = (mirror_dir / path).stat().st_mtime_ns
                except FileNotFoundError:
                    # An expired symlink or removed file must not shadow later roots.
                    continue
                matches[relative_path] = (modified_at, match)

        paths = matches.keys()
        if take != -1:
            paths = sorted(paths, key=lambda path: (-matches[path][0], path))[:take]

        for path in paths:
            _, match = matches[path]
            entry = {"release": release_name, "path": path, "description": description}
            entry.update({field: match.group(index) for field, index in groups.items()})
            result.append({key: value for key, value in entry.items() if value is not None})
            published_paths.add(path)

    return result


def publish_releases(output_path, releases):
    try:
        mode = stat.S_IMODE(output_path.stat().st_mode)
    except FileNotFoundError:
        mode = 0o644

    with NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=output_path.parent,
        prefix=f".{output_path.name}.", delete=False,
    ) as temporary:
        temporary_path = Path(temporary.name)
        try:
            json.dump(releases, temporary)
            temporary.flush()
            os.fsync(temporary.fileno())
            os.chmod(temporary_path, mode)
            temporary.close()
            os.replace(temporary_path, output_path)
        finally:
            temporary.close()
            temporary_path.unlink(missing_ok=True)


def main():
    if len(sys.argv) < 3:
        raise SystemExit(f"Usage: {sys.argv[0]} <mirror_dir> [<mirror_dir> ...] <output_file>")

    config_path = Path(__file__).resolve().with_name("releases.conf")
    config = ConfigParser()
    with config_path.open(encoding="utf-8") as source:
        config.read_file(source)

    mirror_dirs = [Path(path) for path in sys.argv[1:-1]]
    publish_releases(Path(sys.argv[-1]), collect_releases(config, mirror_dirs))


if __name__ == "__main__":
    main()
