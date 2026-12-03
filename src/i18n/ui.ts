/**
 * Diccionario i18n para Comway.
 * Idiomas: es (default), en, zh, pt-BR.
 * Mantener las keys idénticas en los 4 idiomas. Si falta un texto en zh/pt
 * se marca con [TRADUCIR ZH] / [VALIDAR PT] para detectarlo en review.
 *
 * Contenido tomado del sitio en producción (backup en /home/claude/godaddy-backup/public_html/),
 * preservando los textos completos sin resumir. Sólo PT contiene traducciones nuevas
 * (marcadas con [VALIDAR PT] cuando sean inferidas).
 */

export const languages = {
  es: 'Español',
  en: 'English',
  zh: '中文',
  pt: 'Português',
} as const;

export const defaultLang = 'es' as const;
export const showDefaultLang = false;

export type Lang = keyof typeof languages;

export const ui = {
  es: {
    // SEO
    'site.title': 'COMWAY — Conexiones Verdaderas',
    'site.description':
      'Soluciones integrales en telecomunicaciones, IA aplicada e IoT. Diseñamos, implementamos y operamos la infraestructura crítica que potencia tu negocio.',

    // Nav
    'nav.home': 'Inicio',
    'nav.services': 'Servicios',
    'nav.services.business': 'Empresas',
    'nav.services.home': 'Hogar',
    'nav.about': 'Nosotros',
    'nav.blog': 'Blog',
    'nav.contact': 'Contacto',

    // ===== Redesign 2026 v2 =====
    'redesign.hero.h1': 'Conectamos lo que importa. Pensamos lo que viene.',
    'redesign.hero.h2': 'Internet, fibra óptica, redes, cámaras de seguridad e IA aplicada. Proyectos llave en mano para empresas y hogares.',
    'redesign.hero.cta1': 'Empecemos esa conversación',
    'redesign.hero.cta2': 'Conocé nuestras soluciones',
    'redesign.hero.tagline': 'Telco · IT · IA · IoT',

    'redesign.svc.heading': 'Servicios',
    'redesign.svc.intro': 'Conectividad, infraestructura, seguridad e IA aplicada: todo el ciclo del proyecto, de la ingeniería al soporte, con un solo proveedor.',

    'redesign.svc.internet.title': 'Internet Dedicado',
    'redesign.svc.internet.desc': 'Ancho de banda simétrico a medida. IP fija, SLA garantizado y soporte 24/7 para tu empresa.',
    'redesign.svc.fibra.title': 'Fibra Óptica y Obras de Telecomunicaciones',
    'redesign.svc.fibra.desc': 'Tendido de fibra óptica, FTTH, radioenlaces y splicing. Ingeniería, obra y documentación incluidas.',
    'redesign.svc.redes.title': 'Redes y WiFi para Empresas y Hogares',
    'redesign.svc.redes.desc': 'Cableado estructurado, WiFi corporativo y equipamiento de red. Diseño, instalación y soporte.',
    'redesign.svc.camaras.title': 'Cámaras de Seguridad y Videovigilancia',
    'redesign.svc.camaras.desc': 'Videovigilancia, control de acceso y monitoreo remoto. Instalación, configuración y soporte continuo.',
    'redesign.svc.iot.title': 'IoT & Domótica',
    'redesign.svc.iot.desc': 'Edificios inteligentes, control de acceso biométrico, automatización energética y monitoreo remoto.',
    'redesign.svc.ia.title': 'Consultoría en Inteligencia Artificial',
    'redesign.svc.ia.desc': 'IA agéntica aplicada a operaciones, analítica predictiva y automatización inteligente para tu negocio.',

    // Sobre Comway — sección breve corporativa (home)
    'redesign.about.chip': 'Sobre Comway',
    'redesign.about.heading': 'Ingeniería con propósito',
    'redesign.about.lead': 'Más de una década diseñando, instalando y operando infraestructura tecnológica crítica.',
    'redesign.about.body': 'Combinamos ingeniería de campo, consultoría tecnológica y desarrollo de software para entregar soluciones de punta a punta. Acompañamos a empresas, industrias y organismos públicos que necesitan tecnología confiable.',
    'redesign.about.kpi.years': 'Años de trayectoria',
    'redesign.about.kpi.years.value': '+22',
    'redesign.about.kpi.projects': 'Proyectos ejecutados',
    'redesign.about.kpi.projects.value': '+250',
    'redesign.about.kpi.uptime': 'Uptime promedio',
    'redesign.about.kpi.uptime.value': '99.9%',
    'redesign.about.kpi.support': 'Soporte',
    'redesign.about.kpi.support.value': '24/7',
    'redesign.about.diff.heading': 'Qué nos diferencia',
    'redesign.about.diff.1.title': 'Ejecución llave en mano',
    'redesign.about.diff.1.desc': 'Desde la ingeniería de detalle hasta la operación. Un solo interlocutor.',
    'redesign.about.diff.2.title': 'Stack multi-vendor',
    'redesign.about.diff.2.desc': 'Independencia tecnológica: integramos las marcas correctas para cada caso.',
    'redesign.about.diff.3.title': 'IA aplicada real',
    'redesign.about.diff.3.desc': 'No vendemos hype. Implementamos agentes y modelos que resuelven problemas concretos.',

    // Casos de uso — home
    'redesign.cases.chip': 'Proyectos',
    'redesign.cases.heading': 'Resultados que se miden',
    'redesign.cases.intro': 'Una selección de casos representativos del tipo de proyectos que ejecutamos. Datos reales de despliegues en condiciones de campo.',
    'redesign.cases.1.sector': 'Telco',
    'redesign.cases.1.title': 'Tendido de fibra óptica regional',
    'redesign.cases.1.metric': '+1200 km',
    'redesign.cases.1.desc': 'Despliegue de red troncal con redundancia y monitoreo 24/7.',
    'redesign.cases.2.sector': 'Industria',
    'redesign.cases.2.title': 'IoT industrial + visión artificial',
    'redesign.cases.2.metric': '−38%',
    'redesign.cases.2.desc': 'Reducción de paradas no planificadas mediante telemetría y modelos de visión.',
    'redesign.cases.3.sector': 'Gobierno',
    'redesign.cases.3.title': 'Red de videovigilancia urbana',
    'redesign.cases.3.metric': '+450 cámaras',
    'redesign.cases.3.desc': 'Plataforma centralizada con analítica de video y respaldo energético.',
    'redesign.cases.py3.sector': 'Sector público',
    'redesign.cases.py3.title': 'Red corporativa de alta densidad',
    'redesign.cases.py3.metric': '+450 cámaras',
    'redesign.cases.py3.desc': 'Plataforma centralizada con analítica de video y respaldo energético.',

    // Innovación — código mockup decorativo
    'redesign.innovation.code.title': 'agent.py',

    // Hero stats

    'redesign.innovation.chip': 'Innovación',
    'redesign.innovation.heading': 'Investigación aplicada en IA',
    'redesign.innovation.body': 'Profesionales con formación continua en programas de referencia internacional en Inteligencia Artificial Agéntica y Aprendizaje Automático. Trabajamos con experiencia real implementando soluciones de IA y agentes autónomos, en constante perfeccionamiento técnico y actualización.',
    'redesign.innovation.b1': 'Aprendizaje Supervisado',
    'redesign.innovation.b2': 'IA Agéntica',
    'redesign.innovation.b3': 'Deep Learning',

    'redesign.partners.heading': 'Empresas con las que trabajamos',
    'redesign.partners.intro': 'Operadores, fabricantes globales y organismos públicos que confían en nuestra capacidad de ejecución.',

    'redesign.brands.heading': 'Marcas que integramos',
    'redesign.brands.intro': 'Stack multi-vendor certificado: networking, seguridad electrónica, domótica, VoIP y energía/UPS.',


    'redesign.wa.tooltip': 'Chateá con nosotros',

    'redesign.cookies.text': 'Usamos cookies para mejorar su experiencia.',
    'redesign.cookies.accept': 'Aceptar',
    'redesign.cookies.reject': 'Rechazar',
    'redesign.cookies.config': 'Configurar',

    // Cookies banner AAIP
    'cookies.banner.message':
      'Usamos cookies para mejorar tu experiencia y analizar el tráfico. Podés aceptar todas, rechazar opcionales o configurar tus preferencias.',
    'cookies.banner.policy': 'Política de Cookies',
    'cookies.banner.acceptAll': 'Aceptar todo',
    'cookies.banner.rejectOptional': 'Rechazar opcionales',
    'cookies.banner.configure': 'Configurar',
    'cookies.modal.title': 'Preferencias de cookies',
    'cookies.modal.intro':
      'Elegí qué categorías querés permitir. Podés cambiar tu elección en cualquier momento desde el pie de página.',
    'cookies.modal.necessary.title': 'Necesarias',
    'cookies.modal.necessary.desc':
      'Imprescindibles para el funcionamiento del sitio: sesión, seguridad (CSRF), idioma y registro del consentimiento. No se pueden desactivar.',
    'cookies.modal.necessary.always': 'Siempre activas',
    'cookies.modal.analytics.title': 'Analíticas',
    'cookies.modal.analytics.desc':
      'Nos ayudan a entender cómo se usa el sitio (Google Analytics 4) de forma agregada.',
    'cookies.modal.marketing.title': 'Marketing',
    'cookies.modal.marketing.desc':
      'Permiten mostrar publicidad relevante en plataformas externas. Hoy no están activas, se reservan para integraciones futuras.',
    'cookies.modal.personalization.title': 'Personalización',
    'cookies.modal.personalization.desc':
      'Recuerdan preferencias para personalizar contenido y ofertas.',
    'cookies.modal.save': 'Guardar preferencias',
    'cookies.modal.cancel': 'Cancelar',

    // Quote Calculator
    'calc.chip': 'Cotización online',
    'calc.heading': '¿Cuánto cuesta tu solución?',
    'calc.intro': 'Configurá tu proyecto y obtené un rango aproximado al instante. Para una cotización exacta nos escribís por WhatsApp en un click.',
    'calc.tab.business': 'Internet Empresarial',
    'calc.tab.home': 'Hogar Smart',
    'calc.tab.telco': 'Telco / Operador',
    'calc.business.bandwidth': 'Ancho de banda',
    'calc.business.bandwidth.unit': 'Mbps simétricos',
    'calc.business.redundancy': 'Redundancia (doble vía)',
    'calc.business.redundancy.yes': 'Sí, con failover',
    'calc.business.redundancy.no': 'No, vía única',
    'calc.business.ips': 'IPs públicas fijas',
    'calc.business.ips.unit': 'IPs',
    'calc.business.sla': 'Nivel de SLA',
    'calc.business.sla.standard': 'Estándar (8x5)',
    'calc.business.sla.premium': 'Premium (24x7)',
    'calc.home.area': 'Superficie',
    'calc.home.area.s': 'Hasta 80 m²',
    'calc.home.area.m': '80 a 150 m²',
    'calc.home.area.l': '150 a 300 m²',
    'calc.home.area.xl': 'Más de 300 m²',
    'calc.home.cctv': 'CCTV (cámaras)',
    'calc.home.cctv.none': 'Sin CCTV',
    'calc.home.cctv.4': '4 cámaras',
    'calc.home.cctv.8': '8 cámaras',
    'calc.home.cctv.12': '12+ cámaras',
    'calc.home.domotic': 'Domótica',
    'calc.home.domotic.none': 'Sin domótica',
    'calc.home.domotic.lights': 'Luces',
    'calc.home.domotic.climate': 'Luces + clima',
    'calc.home.domotic.scenes': 'Escenas multi-zona',
    'calc.home.domotic.control4': 'Control4 / KNX integral',
    'calc.telco.type': 'Tipo de enlace',
    'calc.telco.type.ftth': 'FTTH (fibra al hogar)',
    'calc.telco.type.radio': 'Radioenlace',
    'calc.telco.type.microwave': 'Microondas licenciado',
    'calc.telco.length': 'Longitud',
    'calc.telco.length.unit': 'km',
    'calc.telco.nodes': 'Nodos / sitios',
    'calc.telco.nodes.unit': 'nodos',
    'calc.range.label': 'Tu configuración',
    'calc.range.consult': 'Cotización a medida',
    'calc.range.disclaimer': 'Por la variabilidad del dólar y de cada relevamiento, no publicamos precios. Pasanos tu configuración y te respondemos con un presupuesto exacto en menos de 24 hs hábiles.',
    'calc.cta.whatsapp': 'Cotizar exacto en WhatsApp',
    'calc.cta.contact': 'Pedir asesoría humana',
    'calc.wa.message': 'Hola Comway, quiero una cotización exacta. Configuré: {config}',

    // Mobile Sticky CTA
    'mcta.whatsapp': 'WhatsApp',
    'mcta.quote': 'Cotizar',
    'mcta.aria': 'Acciones rápidas',
    'mcta.wa_msg': 'Hola Comway, vi su sitio y quiero más info.',

    // Trust Strip
    'trust.enacom': 'Licencia ENACOM 52-E/2017',
    'trust.experience': '+{years} años en el mercado',
    'trust.brands': '+25 marcas integradas',
    'trust.support': 'Soporte humano 24/7',
    'trust.ruc': 'Patente comercial 0138484',

    // Guarantee

    // Hero (legacy — usado en algunos CTAs legacy)
    'hero.cta.primary': 'Contactanos',
    'hero.cta.secondary': 'WhatsApp',

    // Services overview (Lo que Hacemos)
    'services.heading': 'Lo que Hacemos',
    'services.intro':
      'Conectividad, automatización, seguridad electrónica y energía solar: soluciones diseñadas para impulsar tu operación.',


    // ===== About / Nosotros (página completa) — AR =====
    'about.title': 'Nosotros',
    'about.lead':
      'Más de una década creando conexiones verdaderas con tecnología confiable y soluciones llave en mano.',
    'about.intro1':
      'En Comway SRL, creemos que la tecnología solo tiene sentido cuando resuelve problemas reales y mejora vidas.',
    'about.intro2':
      'Desde 2012, nos especializamos en ofrecer soluciones integrales en telecomunicaciones, Inteligencia Artificial, conectividad, automatización y seguridad — combinando ingeniería sólida con visión de futuro.',
    'about.intro3':
      'Nos apasiona acompañar a organizaciones que desafían límites: desde gobiernos que conectan escuelas y seguridad pública, hasta empresas que dependen de redes críticas, agentes de IA y conectividad 24/7.',
    'about.intro4':
      'Ejecutamos proyectos complejos en entornos industriales, rurales y de alta montaña, e implementamos soluciones de IA agéntica que transforman cómo trabajan nuestros clientes.',

    'about.what.heading': 'Qué hacemos',
    'about.what.intro':
      'Nuestro portafolio abarca desde infraestructura física hasta plataformas inteligentes:',
    'about.what.l1': 'Fibra óptica para gobiernos, minería y entornos críticos.',
    'about.what.l2': 'Radioenlaces para zonas rurales, seguridad pública y backup empresarial.',
    'about.what.l3': 'Internet dedicado con SLA, monitoreo y soporte técnico real 24/7.',
    'about.what.l4': 'Domótica para hogares y automatización de edificios corporativos.',
    'about.what.l5': 'Networking corporativo (LAN/WAN/Wi-Fi) de alta densidad.',
    'about.what.l6': 'IoT industrial y agro (control, sensores, telemetría LoRaWAN).',
    'about.what.l7': 'Ciberseguridad y seguridad OT para industrias y gobiernos.',
    'about.what.l8': 'CCTV, alarmas y acceso con gestión remota y visión artificial.',
    'about.what.l9': 'Automatización con inteligencia artificial.',
    'about.what.l10': 'Energía solar para respaldo, ahorro y continuidad operativa.',

    'about.regional.heading': 'Trayectoria y experiencia',
    'about.regional.body1':
      'Desarrollamos proyectos en zonas urbanas, rurales y entornos extremos: desde la puna a más de 4000 msnm hasta zonas industriales y centros urbanos en todo Argentina.',
    'about.regional.body2':
      'Hemos conectado escuelas, hospitales, sistemas de videovigilancia y redes troncales para minería y gobiernos.',
    'about.regional.body3':
      'Nuestro equipo combina ingeniería de campo, consultoría tecnológica y desarrollo de software para entregar soluciones de punta a punta: visión artificial, redes neuronales, sistemas embebidos y más.',

    'about.mission.heading': 'Nuestra misión',
    'about.mission.body':
      'Crear conexiones verdaderas que aseguren operaciones más seguras, ágiles y sostenibles. Más que un proveedor, buscamos ser un aliado estratégico.',

    'about.cities': '📍 Sede: Salta, Argentina',
    'about.contact_line1': '📧 info@comway.com.ar | ☎️ +54 387 605 0860',
    'about.contact_line2': '🟢 WhatsApp: +54 387 605 0860',

    // ===== About — variante PY (genérica, sin nombrar países) =====
    'about.py.lead':
      'Más de una década entregando infraestructura tecnológica confiable y soluciones llave en mano para empresas, industrias y gobiernos.',
    'about.py.intro1':
      'En Comway Paraguay S.A., creemos que la tecnología solo tiene sentido cuando resuelve problemas reales y mejora la operación de quien la usa.',
    'about.py.intro2':
      'Nos especializamos en obras de telecomunicaciones, consultoría en Inteligencia Artificial e IoT industrial, combinando ingeniería, experiencia de campo y visión tecnológica.',
    'about.py.intro3':
      'Acompañamos a organizaciones que desafían límites: empresas que dependen de infraestructura crítica, industrias que automatizan procesos y organismos que necesitan soluciones tecnológicas confiables.',
    'about.py.intro4':
      'Ejecutamos proyectos complejos en entornos industriales, urbanos y de alta exigencia técnica.',
    'about.py.what.intro': 'Nuestro portafolio abarca:',
    'about.py.what.l1': 'Obras de telecomunicaciones: tendido de fibra óptica, radioenlaces y splicing.',
    'about.py.what.l2': 'Networking corporativo de alta densidad (LAN, WAN, Wi-Fi).',
    'about.py.what.l3': 'Domótica residencial y automatización de edificios corporativos.',
    'about.py.what.l4': 'IoT industrial y agro (sensores, telemetría, LoRaWAN).',
    'about.py.what.l5': 'Ciberseguridad y seguridad OT para industrias.',
    'about.py.what.l6': 'CCTV, alarmas y control de acceso con gestión remota y visión artificial.',
    'about.py.what.l7': 'Consultoría en Inteligencia Artificial y agentes autónomos.',
    'about.py.what.l8': 'Energía solar para respaldo, ahorro y continuidad operativa.',
    'about.py.regional.heading': 'Trayectoria y experiencia',
    'about.py.regional.body1':
      'Desarrollamos proyectos en zonas urbanas, rurales y entornos de alta exigencia técnica.',
    'about.py.regional.body2':
      'Hemos integrado redes corporativas, sistemas de videovigilancia, infraestructura de telecomunicaciones y plataformas IoT para clientes empresariales e industriales.',
    'about.py.regional.body3':
      'Nuestro equipo combina ingeniería de campo, consultoría tecnológica y desarrollo de software para entregar soluciones de punta a punta.',
    'about.py.cities': '📍 Sede: Asunción, Paraguay',
    'about.py.contact_line1': '📧 info.py@comway.com.ar | ☎️ +54 387 605 0860',
    'about.py.contact_line2': '🟢 WhatsApp: +54 387 605 0860',

    // ===== Servicios para Empresas (12 servicios) =====
    'biz.title': 'Servicios para Empresas',
    'biz.lead':
      'Soluciones profesionales llave en mano para empresas, industrias y gobiernos: conectividad, seguridad, automatización, energía y más.',
    'biz.s1.title': 'Fibra Óptica',
    'biz.s1.desc':
      'Conectividad de alta capacidad y baja latencia. Redes ópticas para empresas, escuelas, emergencias (911) y sectores críticos.',
    'biz.s2.title': 'Radioenlaces',
    'biz.s3.title': 'Internet Dedicado',
    'biz.s3.desc':
      'Enlaces simétricos exclusivos con SLA y soporte 24/7. Pensado para operaciones críticas con demanda constante.',
    'biz.s4.title': 'Redes & Wi-Fi Experto',
    'biz.s5.title': 'IoT Empresarial',
    'biz.s5.desc':
      'Implementamos sensores, telemetría, control de activos y monitoreo remoto con integración a plataformas industriales.',
    'biz.s6.title': 'Domótica Corporativa',
    'biz.s8.title': 'Seguridad Electrónica',
    'biz.s8.desc':
      'CCTV, alarmas, control de accesos y monitoreo centralizado para sedes empresariales, parques industriales y gobiernos.',
    'biz.s9.title': 'Seguridad OT & Ciberseguridad',
    'biz.s10.title': 'Energía Solar',
    'biz.s11.title': 'Consultoría & Equipamiento',

    // ===== Servicios para el Hogar (5 servicios) =====
    'home.title': 'Servicios para el Hogar',
    'home.lead':
      'Viví un hogar más cómodo, conectado y seguro con nuestras soluciones tecnológicas inteligentes.',

    // Líneas telefónicas (Ventas / Soporte)
    'phones.sales': 'Ventas · Cotizaciones',
    'phones.support': 'Soporte · Postventa',
    'phones.call': 'Llamar',
    'phones.whatsapp': 'WhatsApp',
    'phones.menu.aria': 'Contactanos por teléfono o WhatsApp',

    // Contact page
    'contact.title': 'Contacto',
    'contact.intro': 'Completá el formulario y nuestro equipo se comunicará con vos a la brevedad.',
    'contact.form.name': 'Nombre',
    'contact.form.company': 'Empresa',
    'contact.form.email': 'Email',
    'contact.form.phone': 'Teléfono',
    'contact.form.country': 'País',
    'contact.form.country.placeholder': 'Seleccione un país',
    'contact.form.service': 'Servicio',
    'contact.form.service.placeholder': 'Seleccione un servicio',
    'contact.form.service.infra': 'Infraestructura',
    'contact.form.service.consult': 'Consultoría IT',
    'contact.form.service.network': 'Networking',
    'contact.form.service.cyber': 'Ciberseguridad',
    'contact.form.service.support': 'Soporte técnico',
    'contact.form.service.cloud': 'Soluciones Cloud',
    'contact.form.service.other': 'Otros',
    'contact.form.message': 'Mensaje',
    'contact.form.submit': 'Enviar mensaje',

    // Thanks
    'thanks.title': '¡Gracias por contactarnos!',
    'thanks.desc': 'Tu mensaje fue enviado con éxito. Nuestro equipo se comunicará con vos a la brevedad.',
    'thanks.cta': 'Volver al inicio',

    // Blog

    // Footer

    // Cookies banner

    // Política de Cookies (página)

    // Privacidad (página)

    // Términos (página)

    // ===== Servicios Telco (B2B operadores / ISP / integradores) =====
    'services_telco.meta_title': 'Servicios para empresas de Telecomunicaciones',
    'services_telco.meta_description': 'Ingeniería de campo, diseño de red, mediciones IP, NOC 24/7 y consultoría regulatoria para operadores móviles, ISPs, integradores y gobierno. Capacidad técnica al ritmo de tu proyecto.',
    'services_telco.hero.chip': 'TELCO B2B · OPERADORES · ISPs · INTEGRADORES',
    'services_telco.hero.h1': 'Servicios para Telecomunicaciones',
    'services_telco.hero.sub': 'Acompañamos a operadores, ISPs e integradores con ingeniería de campo, diseño de red, mediciones IP y consultoría regulatoria. Sumamos capacidad técnica al ritmo que tu proyecto necesita.',
    'services_telco.hero.cta1': 'Cotizá tu proyecto',
    'services_telco.hero.cta2': 'Ver casos de uso',
    'services_telco.audience.heading': 'A quién acompañamos',
    'services_telco.audience.intro': 'Trabajamos del lado del operador. Conocemos los tiempos, las exigencias regulatorias y la criticidad de la red.',
    'services_telco.audience.1': 'Operadores móviles',
    'services_telco.audience.2': 'ISPs WISP / FTTH',
    'services_telco.audience.3': 'Integradores y vendors',
    'services_telco.audience.4': 'Gobierno y Defensa',
    'services_telco.catalog.chip': 'Catálogo de servicios',
    'services_telco.catalog.heading': 'Capacidad técnica completa, llave en mano',
    'services_telco.catalog.intro': 'Quince líneas de servicio que se contratan sueltas o como paquete integral. Sin "calidad móvil" ni laboratorio: nos enfocamos en lo que mueve la operación de la red fija e IP.',
    'services_telco.catalog.cta': 'Pedí información',
    'services_telco.geo.heading': 'Alcance geográfico',
    'services_telco.geo.intro': 'Operación directa en todo el país. Equipo propio y red de socios certificados a nivel nacional.',
    'services_telco.geo.direct.title': 'Operación directa',
    'services_telco.geo.direct.body': 'Equipo propio, vehículos y stock de campo. Despliegue en todo el país.',
    'services_telco.geo.partners.title': 'Cobertura con partners',
    'services_telco.geo.partners.body': 'Cobertura nacional con cuadrillas certificadas y un único interlocutor para tu proyecto.',
    'services_telco.cases.chip': 'Casos de uso',
    'services_telco.cases.heading': 'Resultados reales en campo',
    'services_telco.cases.intro': 'Casos anonimizados mientras publicamos los estudios completos.',
    'services_telco.cta.title': '¿Tenés un proyecto telco? Hablemos.',
    'services_telco.cta.sub': 'Contanos a quién operás, qué presión tenés y qué falta. Te respondemos en menos de 24h con un plan real.',
  },

  en: {
    'site.title': 'COMWAY — True Connections',
    'site.description':
      'End-to-end solutions in telecommunications, applied AI and IoT. We design, deploy and operate the critical infrastructure that powers your business.',

    'nav.home': 'Home',
    'nav.services': 'Services',
    'nav.services.business': 'Business',
    'nav.services.home': 'Residential',
    'nav.about': 'About',
    'nav.blog': 'Blog',
    'nav.contact': 'Contact',

    'redesign.hero.h1': 'We connect what matters. We engineer what comes next.',
    'redesign.hero.h2': 'Internet, fiber optics, networking, security cameras and applied AI. Turnkey projects for businesses and homes.',
    'redesign.hero.cta1': 'Start that conversation',
    'redesign.hero.cta2': 'Explore our solutions',
    'redesign.hero.tagline': 'Telco · IT · AI · IoT',

    'redesign.about.chip': 'About Comway',
    'redesign.about.heading': 'Engineering with purpose',
    'redesign.about.lead': 'Over a decade designing, deploying and operating critical technology infrastructure.',
    'redesign.about.body': 'We combine field engineering, technology consulting and software development to deliver true end-to-end solutions for businesses, industries and public agencies.',
    'redesign.about.kpi.years': 'Years of experience',
    'redesign.about.kpi.years.value': '+22',
    'redesign.about.kpi.projects': 'Projects delivered',
    'redesign.about.kpi.projects.value': '+250',
    'redesign.about.kpi.uptime': 'Average uptime',
    'redesign.about.kpi.uptime.value': '99.9%',
    'redesign.about.kpi.support': 'Support',
    'redesign.about.kpi.support.value': '24/7',
    'redesign.about.diff.heading': 'What sets us apart',
    'redesign.about.diff.1.title': 'Turnkey execution',
    'redesign.about.diff.1.desc': 'From detailed engineering to operations. A single point of contact.',
    'redesign.about.diff.2.title': 'Multi-vendor stack',
    'redesign.about.diff.2.desc': 'Technology independence: we integrate the right brands for each use case.',
    'redesign.about.diff.3.title': 'Real applied AI',
    'redesign.about.diff.3.desc': "We don't sell hype. We deploy agents and models that solve concrete problems.",

    'redesign.cases.chip': 'Projects',
    'redesign.cases.heading': 'Results you can measure',
    'redesign.cases.intro': 'A selection of representative projects we execute. Real data from field deployments.',
    'redesign.cases.1.sector': 'Telco',
    'redesign.cases.1.title': 'Regional fiber optic deployment',
    'redesign.cases.1.metric': '+1200 km',
    'redesign.cases.1.desc': 'Backbone network deployment with redundancy and 24/7 monitoring.',
    'redesign.cases.2.sector': 'Industry',
    'redesign.cases.2.title': 'Industrial IoT + computer vision',
    'redesign.cases.2.metric': '−38%',
    'redesign.cases.2.desc': 'Reduction of unplanned downtime through telemetry and vision models.',
    'redesign.cases.3.sector': 'Government',
    'redesign.cases.3.title': 'Urban video surveillance network',
    'redesign.cases.3.metric': '+450 cameras',
    'redesign.cases.3.desc': 'Centralized platform with video analytics and power backup.',
    'redesign.cases.py3.sector': 'Public sector',
    'redesign.cases.py3.title': 'High-density corporate network',
    'redesign.cases.py3.metric': '+450 cameras',
    'redesign.cases.py3.desc': 'Centralized platform with video analytics and power backup.',

    'redesign.innovation.code.title': 'agent.py',


    'redesign.svc.heading': 'Services',
    'redesign.svc.intro': 'Connectivity, infrastructure, security and applied AI — the full project lifecycle, from engineering to support, with a single provider.',

    'redesign.svc.internet.title': 'Dedicated Internet',
    'redesign.svc.internet.desc': 'Custom symmetric bandwidth. Static IP, guaranteed SLA and 24/7 support for your business.',
    'redesign.svc.fibra.title': 'Fiber Optics & Telecom Construction',
    'redesign.svc.fibra.desc': 'Fiber optic deployment, FTTH, radio links and splicing. Engineering, construction and documentation included.',
    'redesign.svc.redes.title': 'Networking & WiFi for Business and Home',
    'redesign.svc.redes.desc': 'Structured cabling, enterprise WiFi and network equipment. Design, installation and support.',
    'redesign.svc.camaras.title': 'Security Cameras & Video Surveillance',
    'redesign.svc.camaras.desc': 'Video surveillance, access control and remote monitoring. Installation, configuration and ongoing support.',
    'redesign.svc.iot.title': 'IoT & Smart Buildings',
    'redesign.svc.iot.desc': 'Smart buildings, biometric access control, energy automation and remote monitoring.',
    'redesign.svc.ia.title': 'AI Consulting',
    'redesign.svc.ia.desc': 'Agentic AI applied to operations, predictive analytics and intelligent automation for your business.',

    'redesign.innovation.chip': 'Innovation',
    'redesign.innovation.heading': 'Applied research in AI',
    'redesign.innovation.body': 'Professionals with continuous training in internationally recognized programs in Agentic AI and Machine Learning. We work with real-world experience implementing AI and autonomous agent solutions, in constant technical refinement and updating.',
    'redesign.innovation.b1': 'Supervised Learning',
    'redesign.innovation.b2': 'Agentic AI',
    'redesign.innovation.b3': 'Deep Learning',

    'redesign.partners.heading': 'Companies we work with',
    'redesign.partners.intro': 'Operators, global manufacturers and public agencies that trust our execution capabilities.',

    'redesign.brands.heading': 'Brands we integrate',
    'redesign.brands.intro': 'Certified multi-vendor stack: networking, electronic security, smart home, VoIP and power/UPS.',


    'redesign.wa.tooltip': 'Chat with us',

    'redesign.cookies.text': 'We use cookies to improve your experience.',
    'redesign.cookies.accept': 'Accept',
    'redesign.cookies.reject': 'Reject',
    'redesign.cookies.config': 'Configure',

    // Cookies banner AAIP
    'cookies.banner.message':
      'We use cookies to improve your experience and analyze traffic. You can accept all, reject optional ones, or configure your preferences.',
    'cookies.banner.policy': 'Cookie Policy',
    'cookies.banner.acceptAll': 'Accept all',
    'cookies.banner.rejectOptional': 'Reject optional',
    'cookies.banner.configure': 'Configure',
    'cookies.modal.title': 'Cookie preferences',
    'cookies.modal.intro':
      'Choose which categories you want to allow. You can change your choice anytime from the footer.',
    'cookies.modal.necessary.title': 'Necessary',
    'cookies.modal.necessary.desc':
      'Required for the site to work: session, security (CSRF), language and consent record. They cannot be disabled.',
    'cookies.modal.necessary.always': 'Always on',
    'cookies.modal.analytics.title': 'Analytics',
    'cookies.modal.analytics.desc':
      'Help us understand how the site is used (Google Analytics 4) in aggregate form.',
    'cookies.modal.marketing.title': 'Marketing',
    'cookies.modal.marketing.desc':
      'Allow showing relevant advertising on external platforms. Currently inactive, reserved for future integrations.',
    'cookies.modal.personalization.title': 'Personalization',
    'cookies.modal.personalization.desc':
      'Remember preferences to personalize content and offers.',
    'cookies.modal.save': 'Save preferences',
    'cookies.modal.cancel': 'Cancel',

    // Quote Calculator
    'calc.chip': 'Online estimate',
    'calc.heading': 'How much does your solution cost?',
    'calc.intro': 'Configure your project and get an instant ballpark range. For an exact quote we are one WhatsApp click away.',
    'calc.tab.business': 'Business Internet',
    'calc.tab.home': 'Smart Home',
    'calc.tab.telco': 'Telco / Operator',
    'calc.business.bandwidth': 'Bandwidth',
    'calc.business.bandwidth.unit': 'Mbps symmetrical',
    'calc.business.redundancy': 'Redundancy (dual path)',
    'calc.business.redundancy.yes': 'Yes, with failover',
    'calc.business.redundancy.no': 'No, single path',
    'calc.business.ips': 'Public static IPs',
    'calc.business.ips.unit': 'IPs',
    'calc.business.sla': 'SLA tier',
    'calc.business.sla.standard': 'Standard (8x5)',
    'calc.business.sla.premium': 'Premium (24x7)',
    'calc.home.area': 'Area',
    'calc.home.area.s': 'Up to 80 m²',
    'calc.home.area.m': '80 to 150 m²',
    'calc.home.area.l': '150 to 300 m²',
    'calc.home.area.xl': 'More than 300 m²',
    'calc.home.cctv': 'CCTV (cameras)',
    'calc.home.cctv.none': 'No CCTV',
    'calc.home.cctv.4': '4 cameras',
    'calc.home.cctv.8': '8 cameras',
    'calc.home.cctv.12': '12+ cameras',
    'calc.home.domotic': 'Home automation',
    'calc.home.domotic.none': 'None',
    'calc.home.domotic.lights': 'Lighting',
    'calc.home.domotic.climate': 'Lighting + climate',
    'calc.home.domotic.scenes': 'Multi-zone scenes',
    'calc.home.domotic.control4': 'Control4 / KNX full',
    'calc.telco.type': 'Link type',
    'calc.telco.type.ftth': 'FTTH (fiber to home)',
    'calc.telco.type.radio': 'Radio link',
    'calc.telco.type.microwave': 'Licensed microwave',
    'calc.telco.length': 'Length',
    'calc.telco.length.unit': 'km',
    'calc.telco.nodes': 'Nodes / sites',
    'calc.telco.nodes.unit': 'nodes',
    'calc.range.label': 'Your configuration',
    'calc.range.consult': 'Custom quote',
    'calc.range.disclaimer': 'We do not publish prices because each project requires a site survey. Send us your configuration and we reply with a precise quote in under 24 business hours.',
    'calc.cta.whatsapp': 'Get exact quote on WhatsApp',
    'calc.cta.contact': 'Talk to a human',
    'calc.wa.message': 'Hi Comway, I would like an exact quote. My configuration: {config}',

    // Mobile Sticky CTA
    'mcta.whatsapp': 'WhatsApp',
    'mcta.quote': 'Get a quote',
    'mcta.aria': 'Quick actions',
    'mcta.wa_msg': 'Hello Comway, I visited your site and would like more info.',

    // Trust Strip
    'trust.enacom': 'ENACOM License 52-E/2017',
    'trust.experience': '{years}+ years in the market',
    'trust.brands': '25+ brands integrated',
    'trust.support': 'Human 24/7 support',
    'trust.ruc': 'Commercial license 0138484',

    // Guarantee

    'hero.cta.primary': 'Contact Us',
    'hero.cta.secondary': 'WhatsApp',

    'services.heading': 'What We Do',
    'services.intro':
      'Connectivity, automation, electronic security and solar energy — solutions designed to empower your operation.',


    // ===== About Us (full page) =====
    'about.title': 'About Us',
    'about.lead':
      'More than a decade building true connections with reliable technology, turnkey solutions, and regional presence.',
    'about.intro1':
      'At Comway SRL, technology only makes sense when it solves real problems and improves lives.',
    'about.intro2':
      'Since 2012, we deliver end-to-end solutions in telecommunications, connectivity, automation and security, combining engineering, hands-on experience and a forward-looking mindset.',
    'about.intro3':
      'We support organizations that push boundaries: from governments connecting schools and public safety to companies relying on mission-critical networks and 24/7 connectivity.',
    'about.intro4':
      'We deploy complex projects in industrial environments, rural areas and high-altitude scenarios.',

    'about.what.heading': 'What we do',
    'about.what.intro': 'Our portfolio ranges from physical infrastructure to intelligent platforms:',
    'about.what.l1': 'Fiber optics for governments, mining and critical environments.',
    'about.what.l2': 'Radio links for rural areas, public safety and enterprise backup.',
    'about.what.l3': 'Dedicated Internet with SLA, monitoring and real 24/7 support.',
    'about.what.l4': 'Home & building automation for residential and corporate facilities.',
    'about.what.l5': 'Corporate networking (LAN/WAN/Wi-Fi) high-density deployments.',
    'about.what.l6': 'Industrial & agro IoT (control, sensors, LoRaWAN telemetry).',
    'about.what.l7': 'Cybersecurity & OT security for industries and government.',
    'about.what.l8': 'CCTV, alarms & access with remote management and computer vision.',
    'about.what.l9': 'AI-powered automation.',
    'about.what.l10': 'Solar energy for backup, savings and operational continuity.',

    'about.regional.heading': 'Regional presence & experience',
    'about.regional.body1':
      'We deploy projects in urban, rural and high-altitude environments across Argentina, including industrial zones and large urban centers.',
    'about.regional.body2':
      'We have connected schools, hospitals, video surveillance systems and backbone networks for mining.',
    'about.regional.body3':
      'Our team combines field engineering, technology consulting and software development to deliver true end-to-end solutions: computer vision, neural networks, embedded systems and more.',

    'about.mission.heading': 'Our mission',
    'about.mission.body':
      'Build true connections that make operations safer, faster and more sustainable. More than a vendor, we aim to be your strategic partner.',

    'about.cities': 'HQ: Salta, Argentina',
    'about.contact_line1': '📧 info@comway.com.ar | ☎️ +54 387 605 0860',
    'about.contact_line2': '🟢 WhatsApp: +54 387 605 0860',

    // PY variant (generic)
    'about.py.lead': 'Over a decade delivering reliable technology infrastructure and turnkey solutions for businesses, industries and government agencies.',
    'about.py.intro1': 'At Comway Paraguay S.A., technology only makes sense when it solves real problems and improves operations.',
    'about.py.intro2': 'We specialize in telecom construction, AI consulting and industrial IoT, combining engineering, field experience and forward-looking vision.',
    'about.py.intro3': 'We support organizations that push boundaries: companies relying on critical infrastructure, industries automating processes, and agencies that need reliable technology.',
    'about.py.intro4': 'We deploy complex projects in industrial, urban and technically demanding environments.',
    'about.py.what.intro': 'Our portfolio covers:',
    'about.py.what.l1': 'Telecom construction: fiber deployment, radio links and splicing.',
    'about.py.what.l2': 'High-density corporate networking (LAN/WAN/Wi-Fi).',
    'about.py.what.l3': 'Residential & corporate building automation.',
    'about.py.what.l4': 'Industrial & agro IoT (sensors, telemetry, LoRaWAN).',
    'about.py.what.l5': 'Cybersecurity and OT security for industries.',
    'about.py.what.l6': 'CCTV, alarms and access control with remote management and computer vision.',
    'about.py.what.l7': 'AI consulting and autonomous agents.',
    'about.py.what.l8': 'Solar energy for backup, savings and operational continuity.',
    'about.py.regional.heading': 'Track record & experience',
    'about.py.regional.body1': 'We deploy projects in urban, rural and technically demanding environments.',
    'about.py.regional.body2': 'We have integrated corporate networks, video surveillance systems, telecom infrastructure and IoT platforms for enterprise and industrial clients.',
    'about.py.regional.body3': 'Our team combines field engineering, technology consulting and software development to deliver true end-to-end solutions.',
    'about.py.cities': 'HQ: Asunción, Paraguay',
    'about.py.contact_line1': '📧 info.py@comway.com.ar | ☎️ +54 387 605 0860',
    'about.py.contact_line2': '🟢 WhatsApp: +54 387 605 0860',

    // ===== Business Services =====
    'biz.title': 'Business Services',
    'biz.lead':
      'Turnkey professional solutions for companies, industries, and governments: connectivity, security, automation, energy, and more.',
    'biz.s1.title': 'Fiber Optics',
    'biz.s1.desc':
      'High-capacity, low-latency connectivity. Optical networks for companies, schools, emergency systems (911), and critical sectors.',
    'biz.s2.title': 'Radio Links',
    'biz.s3.title': 'Dedicated Internet',
    'biz.s3.desc':
      'Exclusive symmetrical links with SLA and 24/7 support. Designed for critical operations with constant demand.',
    'biz.s4.title': 'Networks & Expert Wi-Fi',
    'biz.s5.title': 'Industrial IoT',
    'biz.s5.desc':
      'Deployment of sensors, telemetry, asset control, and remote monitoring with industrial platform integration.',
    'biz.s6.title': 'Corporate Automation',
    'biz.s8.title': 'Electronic Security',
    'biz.s8.desc':
      'CCTV, alarms, access control, and centralized monitoring for corporate facilities, industrial parks, and governments.',
    'biz.s9.title': 'OT Security & Cybersecurity',
    'biz.s10.title': 'Solar Energy',
    'biz.s11.title': 'Consulting & Equipment',

    // ===== Home Services =====
    'home.title': 'Home Services',
    'home.lead':
      'Enjoy a more comfortable, connected, and secure home with our smart technology solutions.',

    // Phone lines (Sales / Support)
    'phones.sales': 'Sales · Quotes',
    'phones.support': 'Support · After-sales',
    'phones.call': 'Call',
    'phones.whatsapp': 'WhatsApp',
    'phones.menu.aria': 'Contact us by phone or WhatsApp',

    'contact.title': 'Contact',
    'contact.intro': 'Fill in the form and our team will get back to you shortly.',
    'contact.form.name': 'Name',
    'contact.form.company': 'Company',
    'contact.form.email': 'Email',
    'contact.form.phone': 'Phone',
    'contact.form.country': 'Country',
    'contact.form.country.placeholder': 'Select a country',
    'contact.form.service': 'Service',
    'contact.form.service.placeholder': 'Select a service',
    'contact.form.service.infra': 'Infrastructure',
    'contact.form.service.consult': 'IT Consulting',
    'contact.form.service.network': 'Networking',
    'contact.form.service.cyber': 'Cybersecurity',
    'contact.form.service.support': 'Tech Support',
    'contact.form.service.cloud': 'Cloud Solutions',
    'contact.form.service.other': 'Other',
    'contact.form.message': 'Message',
    'contact.form.submit': 'Send message',

    'thanks.title': 'Thank you for contacting us!',
    'thanks.desc': 'Your message was sent successfully. Our team will get back to you shortly.',
    'thanks.cta': 'Back to home',







    // ===== Telco Services (B2B carriers / ISP / integrators) =====
    'services_telco.meta_title': 'Services for Telecom companies',
    'services_telco.meta_description': 'Field engineering, network design, IP measurements, 24/7 NOC and regulatory consulting for mobile operators, ISPs, integrators and government. Technical capacity at the pace your project needs.',
    'services_telco.hero.chip': 'TELCO B2B · OPERATORS · ISPs · INTEGRATORS',
    'services_telco.hero.h1': 'Services for Telecom',
    'services_telco.hero.sub': 'We work alongside operators, ISPs and integrators with field engineering, network design, IP measurements and regulatory consulting. We add technical capacity at the pace your project needs.',
    'services_telco.hero.cta1': 'Get a quote',
    'services_telco.hero.cta2': 'See use cases',
    'services_telco.audience.heading': 'Who we work with',
    'services_telco.audience.intro': 'We work on the operator side. We understand timelines, regulatory pressure and how critical the network is.',
    'services_telco.audience.1': 'Mobile operators',
    'services_telco.audience.2': 'ISPs (WISP / FTTH)',
    'services_telco.audience.3': 'Integrators and vendors',
    'services_telco.audience.4': 'Government and Defence',
    'services_telco.catalog.chip': 'Service catalog',
    'services_telco.catalog.heading': 'Full technical capacity, end-to-end',
    'services_telco.catalog.intro': 'Fifteen service lines you can buy standalone or as a bundle. No "mobile QoS / drive test" and no lab certification: we focus on what moves the fixed and IP network.',
    'services_telco.catalog.cta': 'Request info',
    'services_telco.geo.heading': 'Geographic coverage',
    'services_telco.geo.intro': 'Direct operation based in Salta. Nationwide coverage via certified partners.',
    'services_telco.geo.direct.title': 'Direct operation',
    'services_telco.geo.direct.body': 'In-house crews, vehicles and field stock based in Salta with nationwide deployment.',
    'services_telco.geo.partners.title': 'Partner coverage',
    'services_telco.geo.partners.body': 'Nationwide coverage with certified crews and a single point of contact for your project.',
    'services_telco.cases.chip': 'Use cases',
    'services_telco.cases.heading': 'Real outcomes in the field',
    'services_telco.cases.intro': 'Anonymized briefs while we publish full case studies.',
    'services_telco.cta.title': 'Got a telco project? Let’s talk.',
    'services_telco.cta.sub': 'Tell us who you operate for, what pressure you have and what is missing. We answer in under 24h with a real plan.',
  },

  zh: {
    'site.title': 'COMWAY — 真正的连接',
    'site.description':
      '电信、应用 AI 与 IoT 的一体化解决方案。我们为客户的业务设计、部署并运营关键基础设施。',

    'nav.home': '首页',
    'nav.services': '服务',
    'nav.services.business': '企业',
    'nav.services.home': '家庭',
    'nav.about': '关于我们',
    'nav.blog': '博客',
    'nav.contact': '联系',

    'redesign.hero.h1': '连接关键所在，洞见未来所至。',
    'redesign.hero.h2': '互联网、光纤、网络、安防摄像头与人工智能应用。为企业和家庭提供交钥匙工程。',
    'redesign.hero.cta1': '开启这场对话',
    'redesign.hero.cta2': '了解我们的方案',
    'redesign.hero.tagline': 'Telco · IT · AI · IoT',

    'redesign.about.chip': '关于 Comway',
    'redesign.about.heading': '有目标的工程',
    'redesign.about.lead': '十余年专注于关键技术基础设施的设计、部署与运营。',
    'redesign.about.body': '我们融合现场工程、技术咨询与软件开发，为企业、工业及公共机构提供真正端到端的解决方案。',
    'redesign.about.kpi.years': '从业年限',
    'redesign.about.kpi.years.value': '+22',
    'redesign.about.kpi.projects': '已交付项目',
    'redesign.about.kpi.projects.value': '+250',
    'redesign.about.kpi.uptime': '平均在线率',
    'redesign.about.kpi.uptime.value': '99.9%',
    'redesign.about.kpi.support': '支持',
    'redesign.about.kpi.support.value': '24/7',
    'redesign.about.diff.heading': '我们的优势',
    'redesign.about.diff.1.title': '一站式交付',
    'redesign.about.diff.1.desc': '从详细工程到运营。单一对接窗口。',
    'redesign.about.diff.2.title': '多厂商技术栈',
    'redesign.about.diff.2.desc': '技术独立性：为每个用例集成合适的品牌。',
    'redesign.about.diff.3.title': '真正应用的 AI',
    'redesign.about.diff.3.desc': '不是炒作。我们部署解决具体问题的代理与模型。',

    'redesign.cases.chip': '项目案例',
    'redesign.cases.heading': '可衡量的成果',
    'redesign.cases.intro': '精选代表性项目。来自现场部署的真实数据。',
    'redesign.cases.1.sector': '电信',
    'redesign.cases.1.title': '区域光纤铺设',
    'redesign.cases.1.metric': '+1200 km',
    'redesign.cases.1.desc': '具备冗余与 7×24 监控的骨干网络部署。',
    'redesign.cases.2.sector': '工业',
    'redesign.cases.2.title': '工业物联网 + 计算机视觉',
    'redesign.cases.2.metric': '−38%',
    'redesign.cases.2.desc': '通过遥测与视觉模型减少非计划停机。',
    'redesign.cases.3.sector': '政府',
    'redesign.cases.3.title': '城市视频监控网络',
    'redesign.cases.3.metric': '+450 摄像头',
    'redesign.cases.3.desc': '集成视频分析与备用电源的集中式平台。',
    'redesign.cases.py3.sector': '公共部门',
    'redesign.cases.py3.title': '高密度企业网络',
    'redesign.cases.py3.metric': '+450 摄像头',
    'redesign.cases.py3.desc': '集成视频分析与备用电源的集中式平台。',

    'redesign.innovation.code.title': 'agent.py',


    'redesign.svc.heading': '服务',
    'redesign.svc.intro': '连接、基础设施、安防与人工智能应用：从工程设计到运维支持，一个供应商完成项目全周期。',

    'redesign.svc.internet.title': '专线互联网',
    'redesign.svc.internet.desc': '定制对称带宽、固定 IP、SLA 保障，为企业提供 7×24 支持。',
    'redesign.svc.fibra.title': '光纤与电信工程',
    'redesign.svc.fibra.desc': '光纤铺设、FTTH、无线链路、熔接。含工程设计、施工与文档。',
    'redesign.svc.redes.title': '企业与家庭网络及 WiFi',
    'redesign.svc.redes.desc': '结构化布线、企业级 WiFi 和网络设备。设计、安装与支持。',
    'redesign.svc.camaras.title': '安防摄像头与视频监控',
    'redesign.svc.camaras.desc': '视频监控、门禁控制和远程监控。安装、配置与持续支持。',
    'redesign.svc.iot.title': '物联网与智能楼宇',
    'redesign.svc.iot.desc': '智能楼宇、生物识别门禁、能源自动化和远程监控。',
    'redesign.svc.ia.title': '人工智能咨询',
    'redesign.svc.ia.desc': '应用于运营的代理式 AI、预测分析和智能自动化。',

    'redesign.innovation.chip': '创新',
    'redesign.innovation.heading': '人工智能应用研究',
    'redesign.innovation.body': '我们的团队持续接受国际一流的代理式 AI 与机器学习培训，在 AI 与自主代理解决方案的真实落地上具备丰富经验，并不断进行技术精进与更新。',
    'redesign.innovation.b1': '监督学习',
    'redesign.innovation.b2': '代理式 AI',
    'redesign.innovation.b3': '深度学习',

    'redesign.partners.heading': '我们的合作伙伴',
    'redesign.partners.intro': '运营商、全球制造商及政府机构信赖我们的执行能力。',

    'redesign.brands.heading': '我们集成的品牌',
    'redesign.brands.intro': '多厂商认证技术栈：网络、电子安防、智能家居、VoIP 与电源/UPS。',


    'redesign.wa.tooltip': '与我们聊天',

    'redesign.cookies.text': '我们使用 Cookie 改善您的体验。',
    'redesign.cookies.accept': '接受',
    'redesign.cookies.reject': '拒绝',
    'redesign.cookies.config': '设置',

    // Cookies banner AAIP
    'cookies.banner.message':
      '我们使用 Cookie 来改善您的体验并分析流量。您可以接受全部、拒绝可选项或配置偏好。',
    'cookies.banner.policy': 'Cookie 政策',
    'cookies.banner.acceptAll': '接受全部',
    'cookies.banner.rejectOptional': '拒绝可选',
    'cookies.banner.configure': '配置',
    'cookies.modal.title': 'Cookie 偏好设置',
    'cookies.modal.intro': '请选择您允许的类别。您可以随时通过页脚更改。',
    'cookies.modal.necessary.title': '必要',
    'cookies.modal.necessary.desc':
      '网站运行所必需：会话、安全（CSRF）、语言与同意记录。无法禁用。',
    'cookies.modal.necessary.always': '始终启用',
    'cookies.modal.analytics.title': '分析',
    'cookies.modal.analytics.desc': '帮助我们以聚合方式了解网站使用情况（Google Analytics 4）。',
    'cookies.modal.marketing.title': '营销',
    'cookies.modal.marketing.desc':
      '在外部平台上展示相关广告。目前未启用，保留给未来集成。',
    'cookies.modal.personalization.title': '个性化',
    'cookies.modal.personalization.desc': '记住偏好以个性化内容与优惠。',
    'cookies.modal.save': '保存偏好',
    'cookies.modal.cancel': '取消',

    // Quote Calculator
    'calc.chip': '在线报价',
    'calc.heading': '您的解决方案需要多少费用？',
    'calc.intro': '配置您的项目，立即获得估价范围。如需精确报价，点击 WhatsApp 即可联系。',
    'calc.tab.business': '企业互联网',
    'calc.tab.home': '智能家居',
    'calc.tab.telco': '运营商 / Telco',
    'calc.business.bandwidth': '带宽',
    'calc.business.bandwidth.unit': 'Mbps 对称',
    'calc.business.redundancy': '冗余（双路）',
    'calc.business.redundancy.yes': '是，带故障切换',
    'calc.business.redundancy.no': '否，单路',
    'calc.business.ips': '公网静态 IP',
    'calc.business.ips.unit': '个 IP',
    'calc.business.sla': 'SLA 等级',
    'calc.business.sla.standard': '标准（8x5）',
    'calc.business.sla.premium': '高级（24x7）',
    'calc.home.area': '面积',
    'calc.home.area.s': '80 m² 以下',
    'calc.home.area.m': '80 到 150 m²',
    'calc.home.area.l': '150 到 300 m²',
    'calc.home.area.xl': '300 m² 以上',
    'calc.home.cctv': '监控（摄像头）',
    'calc.home.cctv.none': '无监控',
    'calc.home.cctv.4': '4 个摄像头',
    'calc.home.cctv.8': '8 个摄像头',
    'calc.home.cctv.12': '12+ 个摄像头',
    'calc.home.domotic': '智能家居',
    'calc.home.domotic.none': '无',
    'calc.home.domotic.lights': '灯光',
    'calc.home.domotic.climate': '灯光 + 空调',
    'calc.home.domotic.scenes': '多区域场景',
    'calc.home.domotic.control4': 'Control4 / KNX 全套',
    'calc.telco.type': '链路类型',
    'calc.telco.type.ftth': 'FTTH（光纤入户）',
    'calc.telco.type.radio': '无线链路',
    'calc.telco.type.microwave': '授权微波',
    'calc.telco.length': '长度',
    'calc.telco.length.unit': '公里',
    'calc.telco.nodes': '节点 / 站点',
    'calc.telco.nodes.unit': '个节点',
    'calc.range.label': '您的配置',
    'calc.range.consult': '定制报价',
    'calc.range.disclaimer': '由于每个项目需要现场勘查，我们不公开标价。请发送您的配置，我们将在 24 个工作小时内提供精确报价。',
    'calc.cta.whatsapp': '在 WhatsApp 获取精确报价',
    'calc.cta.contact': '联系真人顾问',
    'calc.wa.message': '您好 Comway，我希望获得精确报价。我的配置：{config}',

    // Mobile Sticky CTA
    'mcta.whatsapp': 'WhatsApp',
    'mcta.quote': '报价',
    'mcta.aria': '快捷操作',
    'mcta.wa_msg': '您好 Comway，我访问了您的网站，希望了解更多信息。',

    // Trust Strip
    'trust.enacom': 'ENACOM 牌照 52-E/2017',
    'trust.experience': '{years}+ 年市场经验',
    'trust.brands': '集成 25+ 品牌',
    'trust.support': '24/7 真人支持',
    'trust.ruc': '商业牌照 0138484',

    // Guarantee

    'hero.cta.primary': '联系我们',
    'hero.cta.secondary': 'WhatsApp',

    'services.heading': '我们的服务',
    'services.intro': '连接、自动化、电子安防与太阳能：为您的业务提供更高效的解决方案。',


    // ===== About / 关于我们 =====
    'about.title': '关于我们',
    'about.lead':
      '十余年专注"真正的连接"：可靠的技术、交付到位的整体方案与区域化服务能力。',
    'about.intro1':
      '在 Comway SRL，技术的意义在于解决真实问题、改善用户体验。',
    'about.intro2':
      '自 2012 年起，我们在电信、连接、自动化与安防领域提供端到端方案，融合工程实践、现场经验与前瞻视野。',
    'about.intro3':
      '我们服务于勇于突破的组织：从连接校园与公共安全的政府单位，到依赖关键网络与 7×24 连接的企业。',
    'about.intro4':
      '团队能够在工业环境、乡村地区以及高海拔场景中实施复杂项目。',

    'about.what.heading': '我们做什么',
    'about.what.intro': '我们的能力覆盖从物理基础设施到智能平台：',
    'about.what.l1': '光纤：适用于政府、矿业与关键场景。',
    'about.what.l2': '微波/无线电链路：面向乡村地区、公共安全与企业备份。',
    'about.what.l3': '专线/专用互联网：SLA、监控与 7×24 技术支持。',
    'about.what.l4': '家居与楼宇自动化：住宅与企业楼宇控制。',
    'about.what.l5': 'Networking（LAN/WAN/Wi-Fi）：高密度企业网络部署。',
    'about.what.l6': '工业与农业 IoT：控制、传感器、LoRaWAN 遥测。',
    'about.what.l7': '网络安全与 OT 安全：面向工业与政府。',
    'about.what.l8': '视频监控、报警与门禁：远程管理与计算机视觉。',
    'about.what.l9': 'AI 驱动的自动化。',
    'about.what.l10': '太阳能：用于备份、节能与业务连续性。',

    'about.regional.heading': '历程与经验',
    'about.regional.body1':
      '我们在城市、乡村与高要求技术环境中执行项目：从工业园区到偏远地区。',
    'about.regional.body2':
      '团队建设了学校、医院、视频监控系统以及关键行业的骨干网络。',
    'about.regional.body3':
      '我们融合现场工程、技术咨询与软件开发，交付真正端到端的方案：计算机视觉、神经网络、嵌入式系统等。',

    'about.mission.heading': '我们的使命',
    'about.mission.body':
      '打造"真正的连接"，让运营更安全、更高效、更可持续。我们不仅是供应商，更希望成为值得信赖的战略伙伴。',

    'about.cities': '总部：阿根廷萨尔塔',
    'about.contact_line1': '📧 info@comway.com.ar | ☎️ +54 387 605 0860',
    'about.contact_line2': '🟢 WhatsApp： +54 387 605 0860',

    // PY 变体（通用）
    'about.py.lead': '十余年来，我们为企业、工业及政府机构交付可靠的技术基础设施与一站式解决方案。',
    'about.py.intro1': '在 Comway Paraguay S.A.，技术的意义在于解决真实问题、改进运营。',
    'about.py.intro2': '我们专注于电信工程、人工智能咨询与工业 IoT，融合工程能力、现场经验与前瞻视野。',
    'about.py.intro3': '我们服务于勇于突破的组织：依赖关键基础设施的企业、自动化流程的工业以及需要可靠技术的机构。',
    'about.py.intro4': '我们能够在工业、城市及高技术要求的环境中实施复杂项目。',
    'about.py.what.intro': '我们的能力涵盖：',
    'about.py.what.l1': '电信工程：光纤铺设、无线电链路与熔接。',
    'about.py.what.l2': '高密度企业网络（LAN/WAN/Wi-Fi）。',
    'about.py.what.l3': '住宅与企业楼宇自动化。',
    'about.py.what.l4': '工业与农业 IoT（传感器、遥测、LoRaWAN）。',
    'about.py.what.l5': '面向工业的网络安全与 OT 安全。',
    'about.py.what.l6': 'CCTV、报警与门禁，提供远程管理与计算机视觉。',
    'about.py.what.l7': '人工智能咨询与自主代理。',
    'about.py.what.l8': '太阳能：用于备份、节能与业务连续性。',
    'about.py.regional.heading': '业绩与经验',
    'about.py.regional.body1': '我们在城市、乡村及高技术要求的环境中执行项目。',
    'about.py.regional.body2': '我们为企业及工业客户集成企业网络、视频监控系统、电信基础设施与 IoT 平台。',
    'about.py.regional.body3': '团队融合现场工程、技术咨询与软件开发，提供真正端到端的解决方案。',
    'about.py.cities': '总部：巴拉圭亚松森',
    'about.py.contact_line1': '📧 info.py@comway.com.ar | ☎️ +54 387 605 0860',
    'about.py.contact_line2': '🟢 WhatsApp： +54 387 605 0860',

    // ===== Business Services / 企业服务 =====
    'biz.title': '企业服务',
    'biz.lead': '为企业、工业和政府提供一站式专业解决方案：连接、安全、自动化、能源等。',
    'biz.s1.title': '光纤连接',
    'biz.s1.desc': '高速、低延迟连接。适用于企业、学校、紧急服务（911）及关键行业的光纤网络。',
    'biz.s2.title': '无线链路',
    'biz.s3.title': '专属网络',
    'biz.s3.desc': '具有服务级别协议（SLA）和全天候支持的对称链路。适用于高需求关键业务。',
    'biz.s4.title': '企业网络与Wi-Fi',
    'biz.s5.title': '工业物联网',
    'biz.s5.desc': '传感器部署、远程监控、资产追踪与工业平台集成。',
    'biz.s6.title': '企业自动化',
    'biz.s8.title': '电子安防',
    'biz.s8.desc': '闭路监控、报警系统、门禁与集中监控，适用于企业、工业园区及政府。',
    'biz.s9.title': 'OT与网络安全',
    'biz.s10.title': '太阳能解决方案',
    'biz.s11.title': '咨询与设备',

    // ===== Home Services / 家庭服务 =====
    'home.title': '家庭服务',
    'home.lead': '借助我们的智能科技解决方案，享受更舒适、互联和安全的家居生活。',

    // Líneas telefónicas (Ventas / Soporte)
    'phones.sales': '销售 · 报价',
    'phones.support': '支持 · 售后',
    'phones.call': '拨打',
    'phones.whatsapp': 'WhatsApp',
    'phones.menu.aria': '通过电话或 WhatsApp 联系我们',

    'contact.title': '联系',
    'contact.intro': '请填写表单，我们的团队会尽快与您联系。',
    'contact.form.name': '姓名',
    'contact.form.company': '公司',
    'contact.form.email': '电子邮箱',
    'contact.form.phone': '电话',
    'contact.form.country': '国家',
    'contact.form.country.placeholder': '请选择国家',
    'contact.form.service': '服务',
    'contact.form.service.placeholder': '请选择一项服务',
    'contact.form.service.infra': '基础设施',
    'contact.form.service.consult': 'IT 咨询',
    'contact.form.service.network': '网络',
    'contact.form.service.cyber': '网络安全',
    'contact.form.service.support': '技术支持',
    'contact.form.service.cloud': '云解决方案',
    'contact.form.service.other': '其他',
    'contact.form.message': '留言',
    'contact.form.submit': '发送信息',

    'thanks.title': '感谢您的联系！',
    'thanks.desc': '您的留言已成功发送，我们的团队会尽快与您联系。',
    'thanks.cta': '返回首页',







    // ===== 电信运营商服务 (B2B) =====
    'services_telco.meta_title': '面向电信企业的服务',
    'services_telco.meta_description': '为移动运营商、ISP、集成商及政府客户提供现场工程、网络设计、IP 测量、7×24 NOC 与监管咨询服务。按项目节奏提供技术力量。',
    'services_telco.hero.chip': '电信 B2B · 运营商 · ISP · 集成商',
    'services_telco.hero.h1': '电信服务',
    'services_telco.hero.sub': '我们与运营商、ISP 与集成商并肩工作，提供现场工程、网络设计、IP 测量与监管咨询。按项目节奏补充技术力量。',
    'services_telco.hero.cta1': '获取报价',
    'services_telco.hero.cta2': '查看应用案例',
    'services_telco.audience.heading': '我们的客户',
    'services_telco.audience.intro': '我们站在运营商一边，熟悉时限、监管压力与网络的关键性。',
    'services_telco.audience.1': '移动运营商',
    'services_telco.audience.2': 'ISP (WISP / FTTH)',
    'services_telco.audience.3': '集成商与厂商',
    'services_telco.audience.4': '政府与国防',
    'services_telco.catalog.chip': '服务目录',
    'services_telco.catalog.heading': '完整技术能力，端到端交付',
    'services_telco.catalog.intro': '15 条服务线，可单独采购或整体打包。不含"移动质量/Drive Test"和实验室认证，专注于固网与 IP 业务。',
    'services_telco.catalog.cta': '咨询详情',
    'services_telco.geo.heading': '服务地域',
    'services_telco.geo.intro': '阿根廷西北部直营。其他阿根廷地区、巴拉圭与巴西边境通过认证合作伙伴覆盖。',
    'services_telco.geo.direct.title': '直营区域',
    'services_telco.geo.direct.body': '以萨尔塔为基地，覆盖阿根廷全国。自有团队、车辆与现场库存。',
    'services_telco.geo.partners.title': '伙伴覆盖',
    'services_telco.geo.partners.body': '阿根廷其他省份、巴拉圭与三国交界地区。协调认证团队，对外仍是单一对接人。',
    'services_telco.cases.chip': '应用案例',
    'services_telco.cases.heading': '现场可衡量的成果',
    'services_telco.cases.intro': '完整案例发布前的匿名摘要。',
    'services_telco.cta.title': '有电信项目？我们聊聊。',
    'services_telco.cta.sub': '告诉我们您服务的对象、当前的压力和缺口。我们将在 24 小时内给出真实方案。',
  },

  pt: {
    // PT-BR profissional. Conteúdo traduzido a partir do espanhol/inglês originais.
    'site.title': 'COMWAY — Conexões Verdadeiras',
    'site.description':
      'Soluções integrais em telecomunicações, IA aplicada e IoT. Projetamos, implementamos e operamos a infraestrutura crítica que impulsiona seu negócio.',

    'nav.home': 'Início',
    'nav.services': 'Serviços',
    'nav.services.business': 'Empresas',
    'nav.services.home': 'Residencial',
    'nav.about': 'Sobre nós',
    'nav.blog': 'Blog',
    'nav.contact': 'Contato',

    'redesign.hero.h1': 'Conectamos o que importa. Pensamos o que vem.',
    'redesign.hero.h2': 'Internet, fibra óptica, redes, câmeras de segurança e IA aplicada. Projetos chave na mão para empresas e residências.',
    'redesign.hero.cta1': 'Vamos começar essa conversa',
    'redesign.hero.cta2': 'Conheça nossas soluções',
    'redesign.hero.tagline': 'Telco · IT · IA · IoT',

    'redesign.about.chip': 'Sobre a Comway',
    'redesign.about.heading': 'Engenharia com propósito',
    'redesign.about.lead': 'Mais de uma década projetando, implementando e operando infraestrutura tecnológica crítica.',
    'redesign.about.body': 'Combinamos engenharia de campo, consultoria tecnológica e desenvolvimento de software para entregar soluções de ponta a ponta para empresas, indústrias e órgãos públicos.',
    'redesign.about.kpi.years': 'Anos de experiência',
    'redesign.about.kpi.years.value': '+22',
    'redesign.about.kpi.projects': 'Projetos entregues',
    'redesign.about.kpi.projects.value': '+250',
    'redesign.about.kpi.uptime': 'Uptime médio',
    'redesign.about.kpi.uptime.value': '99.9%',
    'redesign.about.kpi.support': 'Suporte',
    'redesign.about.kpi.support.value': '24/7',
    'redesign.about.diff.heading': 'O que nos diferencia',
    'redesign.about.diff.1.title': 'Execução turnkey',
    'redesign.about.diff.1.desc': 'Da engenharia de detalhe à operação. Um único interlocutor.',
    'redesign.about.diff.2.title': 'Stack multi-vendor',
    'redesign.about.diff.2.desc': 'Independência tecnológica: integramos as marcas certas para cada caso.',
    'redesign.about.diff.3.title': 'IA aplicada de verdade',
    'redesign.about.diff.3.desc': 'Não vendemos hype. Implementamos agentes e modelos que resolvem problemas concretos.',

    'redesign.cases.chip': 'Projetos',
    'redesign.cases.heading': 'Resultados mensuráveis',
    'redesign.cases.intro': 'Uma seleção de casos representativos do tipo de projetos que executamos. Dados reais de implantações em campo.',
    'redesign.cases.1.sector': 'Telco',
    'redesign.cases.1.title': 'Implantação de fibra óptica regional',
    'redesign.cases.1.metric': '+1200 km',
    'redesign.cases.1.desc': 'Implantação de rede backbone com redundância e monitoramento 24/7.',
    'redesign.cases.2.sector': 'Indústria',
    'redesign.cases.2.title': 'IoT industrial + visão computacional',
    'redesign.cases.2.metric': '−38%',
    'redesign.cases.2.desc': 'Redução de paradas não planejadas por meio de telemetria e modelos de visão.',
    'redesign.cases.3.sector': 'Governo',
    'redesign.cases.3.title': 'Rede de videovigilância urbana',
    'redesign.cases.3.metric': '+450 câmeras',
    'redesign.cases.3.desc': 'Plataforma centralizada com análise de vídeo e backup energético.',
    'redesign.cases.py3.sector': 'Setor público',
    'redesign.cases.py3.title': 'Rede corporativa de alta densidade',
    'redesign.cases.py3.metric': '+450 câmeras',
    'redesign.cases.py3.desc': 'Plataforma centralizada com análise de vídeo e backup energético.',

    'redesign.innovation.code.title': 'agent.py',


    'redesign.svc.heading': 'Serviços',
    'redesign.svc.intro': 'Conectividade, infraestrutura, segurança e IA aplicada: todo o ciclo do projeto, da engenharia ao suporte, com um único fornecedor.',

    'redesign.svc.internet.title': 'Internet Dedicada',
    'redesign.svc.internet.desc': 'Banda simétrica sob medida. IP fixo, SLA garantido e suporte 24/7 para sua empresa.',
    'redesign.svc.fibra.title': 'Fibra Óptica e Obras de Telecomunicações',
    'redesign.svc.fibra.desc': 'Lançamento de fibra óptica, FTTH, rádio enlaces e splicing. Engenharia, obra e documentação incluídas.',
    'redesign.svc.redes.title': 'Redes e WiFi para Empresas e Residências',
    'redesign.svc.redes.desc': 'Cabeamento estruturado, WiFi corporativo e equipamentos de rede. Projeto, instalação e suporte.',
    'redesign.svc.camaras.title': 'Câmeras de Segurança e Videomonitoramento',
    'redesign.svc.camaras.desc': 'Videomonitoramento, controle de acesso e monitoramento remoto. Instalação, configuração e suporte contínuo.',
    'redesign.svc.iot.title': 'IoT & Automação Predial',
    'redesign.svc.iot.desc': 'Edifícios inteligentes, controle de acesso biométrico, automação energética e monitoramento remoto.',
    'redesign.svc.ia.title': 'Consultoria em Inteligência Artificial',
    'redesign.svc.ia.desc': 'IA agêntica aplicada a operações, análise preditiva e automação inteligente para seu negócio.',

    'redesign.innovation.chip': 'Inovação',
    'redesign.innovation.heading': 'Pesquisa aplicada em IA',
    'redesign.innovation.body': 'Profissionais com formação contínua em programas de referência internacional em Inteligência Artificial Agêntica e Aprendizado de Máquina. Trabalhamos com experiência real implementando soluções de IA e agentes autônomos, em constante aperfeiçoamento técnico e atualização.',
    'redesign.innovation.b1': 'Aprendizado Supervisionado',
    'redesign.innovation.b2': 'IA Agêntica',
    'redesign.innovation.b3': 'Deep Learning',

    'redesign.partners.heading': 'Empresas com quem trabalhamos',
    'redesign.partners.intro': 'Operadores, fabricantes globais e órgãos públicos que confiam na nossa capacidade de execução.',

    'redesign.brands.heading': 'Marcas que integramos',
    'redesign.brands.intro': 'Stack multi-vendor certificado: rede, segurança eletrônica, automação, VoIP e energia/UPS.',


    'redesign.wa.tooltip': 'Fale conosco',

    'redesign.cookies.text': 'Usamos cookies para melhorar sua experiência.',
    'redesign.cookies.accept': 'Aceitar',
    'redesign.cookies.reject': 'Recusar',
    'redesign.cookies.config': 'Configurar',

    // Cookies banner AAIP
    'cookies.banner.message':
      'Usamos cookies para melhorar sua experiência e analisar o tráfego. Você pode aceitar todas, recusar as opcionais ou configurar suas preferências.',
    'cookies.banner.policy': 'Política de Cookies',
    'cookies.banner.acceptAll': 'Aceitar todas',
    'cookies.banner.rejectOptional': 'Recusar opcionais',
    'cookies.banner.configure': 'Configurar',
    'cookies.modal.title': 'Preferências de cookies',
    'cookies.modal.intro':
      'Escolha quais categorias deseja permitir. Você pode alterar a qualquer momento pelo rodapé.',
    'cookies.modal.necessary.title': 'Necessárias',
    'cookies.modal.necessary.desc':
      'Indispensáveis para o funcionamento do site: sessão, segurança (CSRF), idioma e registro do consentimento. Não podem ser desativadas.',
    'cookies.modal.necessary.always': 'Sempre ativas',
    'cookies.modal.analytics.title': 'Analíticas',
    'cookies.modal.analytics.desc':
      'Ajudam a entender como o site é usado (Google Analytics 4) de forma agregada.',
    'cookies.modal.marketing.title': 'Marketing',
    'cookies.modal.marketing.desc':
      'Permitem exibir publicidade relevante em plataformas externas. No momento estão inativas, reservadas para integrações futuras.',
    'cookies.modal.personalization.title': 'Personalização',
    'cookies.modal.personalization.desc':
      'Lembram preferências para personalizar conteúdo e ofertas.',
    'cookies.modal.save': 'Salvar preferências',
    'cookies.modal.cancel': 'Cancelar',

    // Quote Calculator
    'calc.chip': 'Cotação online',
    'calc.heading': 'Quanto custa a sua solução?',
    'calc.intro': 'Configure seu projeto e obtenha uma faixa estimada na hora. Para uma cotação exata, fale conosco no WhatsApp em um clique.',
    'calc.tab.business': 'Internet Empresarial',
    'calc.tab.home': 'Casa Smart',
    'calc.tab.telco': 'Telco / Operadora',
    'calc.business.bandwidth': 'Largura de banda',
    'calc.business.bandwidth.unit': 'Mbps simétricos',
    'calc.business.redundancy': 'Redundância (rota dupla)',
    'calc.business.redundancy.yes': 'Sim, com failover',
    'calc.business.redundancy.no': 'Não, rota única',
    'calc.business.ips': 'IPs públicos fixos',
    'calc.business.ips.unit': 'IPs',
    'calc.business.sla': 'Nível de SLA',
    'calc.business.sla.standard': 'Padrão (8x5)',
    'calc.business.sla.premium': 'Premium (24x7)',
    'calc.home.area': 'Área',
    'calc.home.area.s': 'Até 80 m²',
    'calc.home.area.m': '80 a 150 m²',
    'calc.home.area.l': '150 a 300 m²',
    'calc.home.area.xl': 'Mais de 300 m²',
    'calc.home.cctv': 'CFTV (câmeras)',
    'calc.home.cctv.none': 'Sem CFTV',
    'calc.home.cctv.4': '4 câmeras',
    'calc.home.cctv.8': '8 câmeras',
    'calc.home.cctv.12': '12+ câmeras',
    'calc.home.domotic': 'Automação',
    'calc.home.domotic.none': 'Sem automação',
    'calc.home.domotic.lights': 'Iluminação',
    'calc.home.domotic.climate': 'Iluminação + clima',
    'calc.home.domotic.scenes': 'Cenas multi-zona',
    'calc.home.domotic.control4': 'Control4 / KNX integral',
    'calc.telco.type': 'Tipo de enlace',
    'calc.telco.type.ftth': 'FTTH (fibra ao lar)',
    'calc.telco.type.radio': 'Rádio enlace',
    'calc.telco.type.microwave': 'Micro-ondas licenciado',
    'calc.telco.length': 'Distância',
    'calc.telco.length.unit': 'km',
    'calc.telco.nodes': 'Nós / sítios',
    'calc.telco.nodes.unit': 'nós',
    'calc.range.label': 'Sua configuração',
    'calc.range.consult': 'Cotação personalizada',
    'calc.range.disclaimer': 'Não publicamos preços porque cada projeto exige levantamento técnico. Envie sua configuração e respondemos com cotação exata em até 24 horas úteis.',
    'calc.cta.whatsapp': 'Cotação exata no WhatsApp',
    'calc.cta.contact': 'Falar com um humano',
    'calc.wa.message': 'Olá Comway, gostaria de uma cotação exata. Minha configuração: {config}',

    // Mobile Sticky CTA
    'mcta.whatsapp': 'WhatsApp',
    'mcta.quote': 'Cotar',
    'mcta.wa_msg': 'Olá Comway, vi seu site e gostaria de mais informações.',
    'mcta.aria': 'Ações rápidas',

    // Trust Strip
    'trust.enacom': 'Licença ENACOM 52-E/2017',
    'trust.experience': '+{years} anos no mercado',
    'trust.brands': '+25 marcas integradas',
    'trust.support': 'Suporte humano 24/7',
    'trust.ruc': 'Patente comercial 0138484',

    // Guarantee

    'hero.cta.primary': 'Fale conosco',
    'hero.cta.secondary': 'WhatsApp',

    'services.heading': 'O que fazemos',
    'services.intro':
      'Conectividade, automação, segurança eletrônica e energia solar: soluções para impulsionar sua operação.',


    // ===== Sobre nós =====
    'about.title': 'Sobre nós',
    'about.lead':
      'Mais de uma década criando conexões verdadeiras com tecnologia confiável, soluções turnkey e presença regional.',
    'about.intro1':
      'Na Comway SRL, acreditamos que a tecnologia só faz sentido quando resolve problemas reais e melhora vidas.',
    'about.intro2':
      'Desde 2012, somos especialistas em soluções integrais em telecomunicações, conectividade, automação e segurança que combinam engenharia, experiência e visão de futuro.',
    'about.intro3':
      'Apaixonamo-nos por acompanhar organizações que desafiam limites: de governos que conectam escolas e segurança pública, a empresas que dependem de redes críticas e conectividade 24/7.',
    'about.intro4':
      'Executamos projetos complexos em ambientes industriais, rurais e de alta montanha.',

    'about.what.heading': 'O que fazemos',
    'about.what.intro':
      'Nosso portfólio abrange desde infraestrutura física até plataformas inteligentes:',
    'about.what.l1': 'Fibra óptica para governos, mineração e ambientes críticos.',
    'about.what.l2': 'Rádio enlaces para áreas rurais, segurança pública e backup empresarial.',
    'about.what.l3': 'Internet dedicada com SLA, monitoramento e suporte técnico real 24/7.',
    'about.what.l4': 'Automação residencial e predial corporativa.',
    'about.what.l5': 'Networking corporativo (LAN/WAN/Wi-Fi) de alta densidade.',
    'about.what.l6': 'IoT industrial e agro (controle, sensores, telemetria LoRaWAN).',
    'about.what.l7': 'Cibersegurança e segurança OT para indústrias e governos.',
    'about.what.l8': 'CCTV, alarmes e acesso com gestão remota e visão computacional.',
    'about.what.l9': 'Automação com inteligência artificial.',
    'about.what.l10': 'Energia solar para backup, economia e continuidade operativa.',

    'about.regional.heading': 'Presença e experiência regional',
    'about.regional.body1':
      'Desenvolvemos projetos em zonas urbanas, rurais e ambientes industriais em toda a Argentina, incluindo regiões de altitude e grandes centros urbanos.',
    'about.regional.body2':
      'Conectamos escolas, hospitais, sistemas de videovigilância e redes troncais para mineração.',
    'about.regional.body3':
      'Nossa equipe combina engenharia de campo, consultoria tecnológica e desenvolvimento de software para entregar soluções ponta a ponta: visão computacional, redes neurais, sistemas embarcados e mais.',

    'about.mission.heading': 'Nossa missão',
    'about.mission.body':
      'Criar conexões verdadeiras que garantam operações mais seguras, ágeis e sustentáveis. Mais que um fornecedor, buscamos ser um parceiro estratégico.',

    'about.cities': '📍 Sede: Salta, Argentina',
    'about.contact_line1': '📧 info@comway.com.ar | ☎️ +54 387 605 0860',
    'about.contact_line2': '🟢 WhatsApp: +54 387 605 0860',

    // PY variante (genérica)
    'about.py.lead': 'Mais de uma década entregando infraestrutura tecnológica confiável e soluções turnkey para empresas, indústrias e órgãos públicos.',
    'about.py.intro1': 'Na Comway Paraguay S.A., a tecnologia só tem sentido quando resolve problemas reais e melhora a operação.',
    'about.py.intro2': 'Especializamo-nos em obras de telecomunicações, consultoria em IA e IoT industrial, combinando engenharia, experiência de campo e visão tecnológica.',
    'about.py.intro3': 'Acompanhamos organizações que desafiam limites: empresas com infraestrutura crítica, indústrias que automatizam processos e órgãos que precisam de tecnologia confiável.',
    'about.py.intro4': 'Executamos projetos complexos em ambientes industriais, urbanos e de alta exigência técnica.',
    'about.py.what.intro': 'Nosso portfólio abrange:',
    'about.py.what.l1': 'Obras de telecomunicações: lançamento de fibra óptica, rádio enlaces e splicing.',
    'about.py.what.l2': 'Networking corporativo de alta densidade (LAN, WAN, Wi-Fi).',
    'about.py.what.l3': 'Automação residencial e predial corporativa.',
    'about.py.what.l4': 'IoT industrial e agro (sensores, telemetria, LoRaWAN).',
    'about.py.what.l5': 'Cibersegurança e segurança OT para indústrias.',
    'about.py.what.l6': 'CCTV, alarmes e controle de acesso com gestão remota e visão computacional.',
    'about.py.what.l7': 'Consultoria em Inteligência Artificial e agentes autônomos.',
    'about.py.what.l8': 'Energia solar para backup, economia e continuidade operacional.',
    'about.py.regional.heading': 'Trajetória e experiência',
    'about.py.regional.body1': 'Desenvolvemos projetos em zonas urbanas, rurais e ambientes de alta exigência técnica.',
    'about.py.regional.body2': 'Integramos redes corporativas, sistemas de videovigilância, infraestrutura de telecomunicações e plataformas IoT para clientes empresariais e industriais.',
    'about.py.regional.body3': 'Nossa equipe combina engenharia de campo, consultoria tecnológica e desenvolvimento de software para entregar soluções de ponta a ponta.',
    'about.py.cities': '📍 Sede: Assunção, Paraguai',
    'about.py.contact_line1': '📧 info.py@comway.com.ar | ☎️ +54 387 605 0860',
    'about.py.contact_line2': '🟢 WhatsApp: +54 387 605 0860',

    // ===== Serviços para Empresas =====
    'biz.title': 'Serviços para Empresas',
    'biz.lead':
      'Soluções profissionais turnkey para empresas, indústrias e governos: conectividade, segurança, automação, energia e mais.',
    'biz.s1.title': 'Fibra Óptica',
    'biz.s1.desc':
      'Conectividade de alta capacidade e baixa latência. Redes ópticas para empresas, escolas, emergências (911) e setores críticos.',
    'biz.s2.title': 'Rádio Enlaces',
    'biz.s3.title': 'Internet Dedicada',
    'biz.s3.desc':
      'Enlaces simétricos exclusivos com SLA e suporte 24/7. Pensado para operações críticas com demanda constante.',
    'biz.s4.title': 'Redes & Wi-Fi Avançado',
    'biz.s5.title': 'IoT Empresarial',
    'biz.s5.desc':
      'Implementamos sensores, telemetria, controle de ativos e monitoramento remoto com integração a plataformas industriais.',
    'biz.s6.title': 'Automação Corporativa',
    'biz.s8.title': 'Segurança Eletrônica',
    'biz.s8.desc':
      'CCTV, alarmes, controle de acesso e monitoramento centralizado para sedes empresariais, parques industriais e governos.',
    'biz.s9.title': 'Segurança OT & Cibersegurança',
    'biz.s10.title': 'Energia Solar',
    'biz.s11.title': 'Consultoria & Equipamentos',

    // ===== Serviços Residenciais =====
    'home.title': 'Serviços Residenciais',
    'home.lead':
      'Viva uma casa mais confortável, conectada e segura com nossas soluções tecnológicas inteligentes.',

    // Linhas telefônicas (Vendas / Suporte)
    'phones.sales': 'Vendas · Cotações',
    'phones.support': 'Suporte · Pós-venda',
    'phones.call': 'Ligar',
    'phones.whatsapp': 'WhatsApp',
    'phones.menu.aria': 'Fale conosco por telefone ou WhatsApp',

    'contact.title': 'Contato',
    'contact.intro': 'Preencha o formulário e nossa equipe entrará em contato em breve.',
    'contact.form.name': 'Nome',
    'contact.form.company': 'Empresa',
    'contact.form.email': 'E-mail',
    'contact.form.phone': 'Telefone',
    'contact.form.country': 'País',
    'contact.form.country.placeholder': 'Selecione um país',
    'contact.form.service': 'Serviço',
    'contact.form.service.placeholder': 'Selecione um serviço',
    'contact.form.service.infra': 'Infraestrutura',
    'contact.form.service.consult': 'Consultoria de TI',
    'contact.form.service.network': 'Redes',
    'contact.form.service.cyber': 'Cibersegurança',
    'contact.form.service.support': 'Suporte técnico',
    'contact.form.service.cloud': 'Soluções em Nuvem',
    'contact.form.service.other': 'Outros',
    'contact.form.message': 'Mensagem',
    'contact.form.submit': 'Enviar mensagem',

    'thanks.title': 'Obrigado por entrar em contato!',
    'thanks.desc': 'Sua mensagem foi enviada com sucesso. Nossa equipe entrará em contato em breve.',
    'thanks.cta': 'Voltar ao início',







    // ===== Serviços Telco (B2B operadoras / ISP / integradores) =====
    'services_telco.meta_title': 'Serviços para empresas de Telecomunicações',
    'services_telco.meta_description': 'Engenharia de campo, projeto de rede, medições IP, NOC 24/7 e consultoria regulatória para operadoras móveis, ISPs, integradores e governo. Capacidade técnica no ritmo do seu projeto.',
    'services_telco.hero.chip': 'TELCO B2B · OPERADORAS · ISPs · INTEGRADORES',
    'services_telco.hero.h1': 'Serviços para Telecomunicações',
    'services_telco.hero.sub': 'Caminhamos junto a operadoras, ISPs e integradores com engenharia de campo, projeto de rede, medições IP e consultoria regulatória. Somamos capacidade técnica no ritmo que seu projeto precisa.',
    'services_telco.hero.cta1': 'Cotizar projeto',
    'services_telco.hero.cta2': 'Ver casos de uso',
    'services_telco.audience.heading': 'Quem acompanhamos',
    'services_telco.audience.intro': 'Trabalhamos do lado da operadora. Conhecemos prazos, exigências regulatórias e a criticidade da rede.',
    'services_telco.audience.1': 'Operadoras móveis',
    'services_telco.audience.2': 'ISPs (WISP / FTTH)',
    'services_telco.audience.3': 'Integradores e vendors',
    'services_telco.audience.4': 'Governo e Defesa',
    'services_telco.catalog.chip': 'Catálogo de serviços',
    'services_telco.catalog.heading': 'Capacidade técnica completa, chave na mão',
    'services_telco.catalog.intro': 'Quinze linhas de serviço contratáveis avulsas ou como pacote integral. Sem "qualidade móvel/drive test" e sem laboratório: foco no que move a rede fixa e IP.',
    'services_telco.catalog.cta': 'Pedir informações',
    'services_telco.geo.heading': 'Cobertura geográfica',
    'services_telco.geo.intro': 'Operação direta no país. Equipe própria e rede de parceiros certificados em todo o território.',
    'services_telco.geo.direct.title': 'Operação direta',
    'services_telco.geo.direct.body': 'Equipe própria, veículos e estoque de campo. Implantação em todo o país.',
    'services_telco.geo.partners.title': 'Cobertura com parceiros',
    'services_telco.geo.partners.body': 'Cobertura nacional com equipes certificadas e ponto único de contato.',
    'services_telco.cases.chip': 'Casos de uso',
    'services_telco.cases.heading': 'Resultados reais em campo',
    'services_telco.cases.intro': 'Resumos anonimizados enquanto publicamos os casos completos.',
    'services_telco.cta.title': 'Tem um projeto telco? Vamos conversar.',
    'services_telco.cta.sub': 'Conte para quem opera, qual a pressão e o que falta. Respondemos em menos de 24h com um plano real.',
  },
} as const;

export type UIKey = keyof (typeof ui)['es'];
