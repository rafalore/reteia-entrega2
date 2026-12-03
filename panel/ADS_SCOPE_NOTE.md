# Nota de alcance: Módulo de Ads en Reteia

## Principio rector (del usuario, 2026-08-05)

> "manejar el 100% de cada red social desde reteia, nada de acceder a los paneles de ellos"

Esto significa que el módulo de Publicidad / Ads debe operar como el panel nativo de cada red social:

- Crear, editar, pausar y eliminar campañas publicitarias desde `/admin/ads/campaigns`.
- Crear/editar ad sets con targeting y audiencias desde `/admin/ads/adsets`.
- Crear/editar audiencias (custom, lookalike, retargeting) desde `/admin/ads/audiences`.
- Crear/editar creativos (imagen, video, carrusel, texto) desde `/admin/ads/creativos`.
- Crear/editar/pausar ads desde `/admin/ads/ads`.
- Sincronizar y visualizar métricas desde `/admin/ads/metrics`.
- Test de conexión con diagnóstico claro.

Para redes sin credenciales OAuth vivas, la UI debe estar completa y mostrar stubs/instrucciones exactas de qué permisos/scopes/apps se necesitan para activar cada función.

## Redes a cubrir

Meta (Facebook/Instagram), LinkedIn, X/Twitter, TikTok, Pinterest, YouTube, Google Ads (opcional futuro).

## Informe final requerido

Debe destacar explícitamente qué operaciones de cada red se pueden hacer 100% desde Reteia y qué requiere credenciales/permisos de terceros.
