# Share links

A share link holds a whole project in the address, after `#`:

```
https://cstausland.github.io/webflukt/#project=<data>
```

The browser never sends the part after `#` to the server, so the project goes from the person who shares it to the person who opens it and nowhere else. Opening a link makes the project one of the reader's own, in their browser (design note, section 5).

WebFlukt makes these links with Project, Share a link. They can also be made by other programs, such as a Python script next to a configuration, with the format below. This is **version 1** of the format. WebFlukt will keep opening version 1 links when it changes; a later version would be marked by a higher number in `"webflukt"`.

## The format

`<data>` is a JSON object, encoded as UTF-8, compressed with raw DEFLATE (RFC 1951, without a zlib or gzip header), and written in base64url (RFC 4648, section 5) without `=` padding.

| Member | | What it holds |
|---|---|---|
| `"webflukt"` | required | The version of the format: `1` |
| `"name"` | required | The project's name, as the reader's project list shows it |
| `"main"` | required | The path of the configuration that Run runs; one of the paths in `"files"` |
| `"files"` | required | Every file of the project, by path: `{ "path": "text" }`. Paths are relative, with `/` between folders, as the configurations name them |
| `"charts"` | optional | The charts: a list of `{ "x": "time", "ys": ["geo.altitude", "aero.mach"] }`, with the names of outputs as the Outputs panel lists them |
| `"units"` | optional | The units chosen for showing outputs: `{ "geo.altitude": "km" }` |

When a link opens, WebFlukt checks that:

- each path stays inside the project: no `..`, no drive letters, no absolute paths;
- `"main"` is among the files;
- each file is text. A project with files that are not text, such as JPL's ephemerides, is shared as a zip file instead. Flukt's data files that WebFlukt hosts (`de440s.bsp`, `moon_pa_de440_200625.bpc`, `finals2000A.all`) need not be in a link: a configuration that names them gets them from the site.

Charts and units that do not fit are left out, and the rest of the link still opens.

**Length.** WebFlukt makes links of up to 64,000 characters after `#`, and opens links of up to 256,000. Browsers take addresses that long, but some mail and chat programs cut long links short; a zip file is safer beyond about 8,000 characters.

## Making a link in Python

Python's standard library is enough:

```python
import base64, json, pathlib, zlib

def webflukt_link(main, files, name, charts=None, units=None,
                  site="https://cstausland.github.io/webflukt/"):
    """files: {path: text}, with the paths the configuration uses."""
    payload = {"webflukt": 1, "name": name, "main": main, "files": files}
    if charts is not None or units is not None:
        payload["charts"] = charts or []
        payload["units"] = units or {}
    packer = zlib.compressobj(9, zlib.DEFLATED, -15)   # raw DEFLATE: no header
    packed = packer.compress(json.dumps(payload).encode("utf-8")) + packer.flush()
    return site + "#project=" + base64.urlsafe_b64encode(packed).decode("ascii").rstrip("=")

folder = pathlib.Path("examples")
paths = ["flat_earth_rocket.jsonc", "data/small_motor.csv", "data/small_rocket_cd.csv"]
print(webflukt_link("flat_earth_rocket.jsonc",
                    {p: (folder / p).read_text(encoding="utf-8") for p in paths},
                    name="My rocket",
                    charts=[{"x": "time", "ys": ["geo.altitude"]}],
                    units={"geo.altitude": "km"}))
```

A link made this way was checked against WebFlukt's own reader on 30 November 2026: the files, charts and units came back as they were.

Before the site is public, the same link works with `http://localhost:4173/webflukt/` as `site`, after `npm run build` and `npm run preview`.

## Possibly, later

Flukt's Python package could make such links itself, for example `flukt.webflukt_link("flat_earth_rocket.jsonc")`, collecting the files a configuration reads as `flukt run` does. That is not planned: Flukt is not to change for WebFlukt's links now. Until then, the function above does the same with the files listed by hand.
