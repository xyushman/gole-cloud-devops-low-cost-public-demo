# Notices

## What the MIT licence covers

[`LICENSE`](LICENSE) (MIT) covers the files in this repository: the API stub,
the Docker and nginx configuration, the scripts, the workflows and the
documentation text.

## What the MIT licence does not cover

It does not cover the **Gole Number System**, the **Gole fonts** or the Gole
symbol artwork. Those are governed by the **Gole Number System Community
Licence v1.0** — https://www.esetu.in/gole-number-system/licence.

- The Gole fonts (`@esetu-solutions/gole-number-system-fonts`) are installed
  as a dependency of the official `@gole-number-system/gole-core` package and
  are **not modified** or redistributed by this repository.
- All decimal ↔ Gole conversion in this repository is done by the official
  `@gole-number-system/gole-core` package (MIT); there is no second
  implementation of the mapping.
- The Gole fonts are not served by the API: it returns text (Gole digits,
  pairs, labels and PUA codepoints), and the font is for pages that render it.

## Attribution

Gole Number System™ by eSetu Solutions Pvt. Ltd. - https://esetu.in
