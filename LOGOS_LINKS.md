# Logos — fuentes y estado de validación

Este archivo lista, para cada logo usado en `/public/logos/brands/` y
`/public/logos/clients/`, la URL desde donde se descargó el SVG. El cliente
puede validar cada link y reemplazarlos manualmente si dispone de un asset
oficial autorizado.

> Disclaimer legal: las marcas son propiedad de sus respectivos titulares.
> El uso aquí es **estrictamente informativo** para indicar las relaciones
> comerciales o el stack tecnológico que Comway integra. Si el titular
> requiere la baja, escribir a `info@comway.com.ar`.

## Marcas que integramos (`/public/logos/brands/`)

| Slug          | Marca               | Estado         | Origen / URL                                                                            |
|---------------|---------------------|----------------|-----------------------------------------------------------------------------------------|
| mikrotik      | MikroTik            | OFICIAL        | https://cdn.worldvectorlogo.com/logos/mikrotik.svg                                      |
| ubiquiti      | Ubiquiti            | OFICIAL (icon) | https://cdn.simpleicons.org/ubiquiti                                                    |
| cisco         | Cisco               | OFICIAL        | https://cdn.worldvectorlogo.com/logos/cisco-2.svg                                       |
| huawei        | Huawei              | OFICIAL        | https://cdn.worldvectorlogo.com/logos/huawei-2.svg                                      |
| zte           | ZTE                 | OFICIAL        | https://commons.wikimedia.org/wiki/File:ZTE-logo.svg                                    |
| fiberhome     | FiberHome           | placeholder    | (no se encontró SVG oficial accesible) — sugerido: https://www.fiberhome.com/           |
| tplink        | TP-Link             | OFICIAL        | https://cdn.worldvectorlogo.com/logos/tp-link-1.svg                                     |
| cambium       | Cambium Networks    | OFICIAL        | https://commons.wikimedia.org/wiki/File:Cambium_Networks_logo.svg                       |
| dahua         | Dahua               | OFICIAL        | https://commons.wikimedia.org/wiki/File:Dahua_Technology_logo.svg                       |
| hikvision     | Hikvision           | OFICIAL        | https://cdn.worldvectorlogo.com/logos/hikvision-1.svg                                   |
| zkteco        | ZKTeco              | placeholder    | sugerido: https://www.zkteco.com/                                                       |
| glctec        | GLC Tec             | placeholder    | sugerido: https://glctec.com/                                                           |
| qnap          | QNAP                | OFICIAL (icon) | https://cdn.simpleicons.org/qnap                                                        |
| shelly        | Shelly              | OFICIAL (icon) | https://cdn.simpleicons.org/shelly                                                      |
| control4      | Control4            | placeholder    | sugerido: https://www.control4.com/                                                     |
| fibaro        | Fibaro              | placeholder    | sugerido: https://www.fibaro.com/                                                       |
| grandstream   | Grandstream         | placeholder    | sugerido: https://www.grandstream.com/                                                  |
| eaton         | Eaton               | OFICIAL        | https://cdn.worldvectorlogo.com/logos/eaton-corporation-logo.svg                        |
| apc           | APC                 | OFICIAL        | https://cdn.worldvectorlogo.com/logos/apc-1.svg                                         |

## Empresas con las que trabajamos (`/public/logos/clients/`)

| Slug           | Cliente / Operador        | Estado      | Origen / URL                                                          |
|----------------|---------------------------|-------------|-----------------------------------------------------------------------|
| zte            | ZTE                       | OFICIAL     | https://commons.wikimedia.org/wiki/File:ZTE-logo.svg                  |
| huawei         | Huawei                    | OFICIAL     | https://cdn.worldvectorlogo.com/logos/huawei-2.svg                    |
| telecom        | Telecom Argentina         | OFICIAL     | https://cdn.worldvectorlogo.com/logos/telecom-argentina.svg           |
| claro          | Claro                     | OFICIAL     | https://cdn.worldvectorlogo.com/logos/claro-1.svg                     |
| jujuy_digital  | Jujuy Digital             | placeholder | sugerido: https://jujuydigital.com.ar/                                |
| refsa          | REFSA                     | placeholder | sugerido: https://refsa.gov.ar/                                       |
| gob_salta      | Gobierno de Salta         | placeholder | sugerido: https://www.salta.gob.ar/                                   |
| gob_jujuy      | Gobierno de Jujuy         | placeholder | sugerido: https://prensa.jujuy.gob.ar/ (escudo oficial)               |

## Logos Comway (`/public/brand/`)

| Asset            | Origen                                        | Tamaño descargado |
|------------------|-----------------------------------------------|-------------------|
| logo-solo.webp   | `/home/claude/grafica/Logo solo.png`           | 1750×1750 → webp  |
| logo-blanco.webp | `/home/claude/grafica/logo-blanco.png`         | 599×600 → webp    |
| logo-azul.webp   | `/home/claude/grafica/logo-azul.png`           | 599×600 → webp    |
| logo-slogan.webp | `/home/claude/grafica/Logo con slogan transparente.png` | 2953×827 → webp |
| favicon.ico      | `/home/claude/grafica/favicon.ico`             | (binario ICO)     |

## Cómo reemplazar un logo

1. Conseguir el SVG oficial del titular (sección "press" del sitio oficial,
   o pedir directamente a Marketing).
2. Reemplazar el archivo correspondiente en `/public/logos/brands/<slug>.svg`
   o `/public/logos/clients/<slug>.svg` manteniendo el mismo nombre.
3. Verificar que el viewBox del SVG no excede 4× el aspect del slot (160×40
   px aprox). Si es muy grande, ajustarlo o usar la versión "horizontal".
4. Re-build: `bun run build`.

## Marcas placeholder pendientes (a reemplazar cuando haya asset oficial)

- FiberHome
- ZKTeco
- GLC Tec
- Control4
- Fibaro
- Grandstream
- Jujuy Digital
- REFSA
- Gobierno de Salta
- Gobierno de Jujuy
