---
title: Login Y 2FA
description: Cómo ingresar al panel con contraseña + código 2FA y cómo configurarlo la primera vez.
audience: user
tags: [guides, login, 2fa]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> **¿Qué es esto y para qué sirve?** Esta guía explica cómo ingresar al panel y cómo activar el **doble factor de autenticación (2FA)**, la medida de seguridad que pide un código de tu celular además de la contraseña. El acceso requiere **ambos**: sin contraseña y código 2FA no podés entrar.

# 🔐 Login y 2FA

## 🚪 Login

1. Andá a la URL de login de tu panel, por ejemplo:
   ```
   https://reteia.comway.com.ar:27443/admin/login
   ```
2. Completá los tres campos del formulario:
   - **Usuario** (el que te dieron al crearte la cuenta).
   - **Contraseña**.
   - **Código 2FA**: el código de 6 dígitos de tu app de autenticación.
3. Hacé clic en **Ingresar**.

> [!IMPORTANT]
> Los tres campos van juntos en la misma pantalla: usuario, contraseña y código 2FA. No hay pasos separados.

> [!INFO]
> Si fallás varios intentos seguidos, el panel bloquea temporalmente tu IP por protección contra fuerza bruta. Esperá los minutos que indica el mensaje y probá de nuevo.

---

## 📱 Configurar 2FA (primera vez)

Cuando un administrador te crea el usuario, tu 2FA todavía no está configurado. Al primer login:

1. Ingresá tu **usuario** y **contraseña**.
2. En **Código 2FA** escribí el código inicial `100104` (el mismo para todos; solo funciona mientras tu 2FA está pendiente de configurar).
3. Hacé clic en **Ingresar**. El panel te lleva a la pantalla **Configurá tu autenticación de dos factores** con un **código QR**.
4. Abrí una app de autenticación en tu celular:
   - [Google Authenticator](https://support.google.com/accounts/answer/1066447)
   - [Microsoft Authenticator](https://support.microsoft.com/account-billing/set-up-an-authenticator-app-as-your-two-factor-verification-method-2d8ac239-a5f9-49f4-8c8d-f2a2a4b3f6f5)
   - [Authy](https://authy.com/guides/)
5. Tocá **+** → **Escanear código QR** y apuntá la cámara al QR en pantalla. Si no podés escanear, copiá el **secret manual** que aparece debajo del QR. El mismo QR y secret se mantienen entre cargas de la pantalla: si recargás por accidente, el código que ya escaneaste en la app sigue siendo válido.
6. Ingresá el código de 6 dígitos que aparece en la app. Si al pegar el código te quedó un espacio al principio o al final, no pasa nada: el panel lo ignora.
7. Hacé clic en **Activar 2FA y entrar**.

> [!IMPORTANT]
> El código cambia cada 30 segundos. Si te da error, esperá al siguiente. Guardá el **secret manual** o una captura del QR en un lugar seguro: es tu única forma de recuperar el acceso si perdés el celular. Cuando el 2FA obligatorio está activado en la instalación, al activar tu segundo factor el panel también te muestra **8 códigos de respaldo** (formato `ABCD-EFGH`): guardalos en un lugar seguro, porque se muestran **una sola vez** y cada uno sirve para un único ingreso de emergencia.

---

## 🔑 Login diario con 2FA

1. Ingresá **usuario**, **contraseña** y el **código 2FA** actual de tu app.
2. Hacé clic en **Ingresar**.

---

## Si algo sale mal

| Síntoma | Causa probable | Solución |
|---|---|---|
| "El código tiene que tener 6 dígitos, sin espacios ni letras" | El código pegado no tiene formato de código (quedó cortado o trajo caracteres de más). | Copialo de nuevo de tu app autenticadora. |
| "Ese código ya venció" | El código fue válido hace unos segundos pero salió de la ventana de tolerancia (el reloj del celular y del servidor difieren unos segundos). | Esperá a que la app muestre uno nuevo e intentá de nuevo. |
| "Código incorrecto. Verificá el código de tu app autenticadora" | El código tiene formato válido pero no corresponde a tu cuenta. | Revisá que estés mirando la entrada correcta en la app; si te quedan pocos intentos, el aviso te lo dice. |
| "Demasiados intentos con el código. Probá de nuevo en N minutos" | Se alcanzó el máximo de intentos fallidos (lockout temporal). | Esperá los minutos que indica el mensaje y probá de nuevo. |
| El código 2FA da error pero está bien escrito | El código cambia cada 30 segundos y expiró a mitad de tipeo. | Esperá al código siguiente de la app e ingresalo de una. |
| "Demasiados intentos fallidos. El acceso está bloqueado…" / "Se habilita a las HH:MM" | El panel bloqueó tu IP o tu cuenta por 5 intentos fallidos dentro de 15 minutos (protección contra fuerza bruta). | El cartel muestra la hora exacta a la que se habilita el acceso, en la hora de tu dispositivo. Esperá y probá de nuevo después de esa hora. |
| Perdí el celular o la app | Sin el código (y sin el secret de respaldo ni los códigos backup) no podés entrar. | Usá un código de respaldo si lo guardaste; si no, necesitás que un administrador resetee tu 2FA (ver abajo). |

### 🆘 ¿Perdiste el 2FA?

> [!WARNING]
> El reseteo de 2FA existe en el sistema (el administrador necesita el permiso *Gestionar usuarios*), pero en esta versión **no hay un botón en la pantalla de usuarios**: lo tiene que hacer el equipo técnico con acceso al servidor. Comunicate con quien administra tu instalación. Una vez reseteado, tu cuenta vuelve al estado "2FA pendiente" y lo configurás de nuevo con el código inicial al ingresar.

---

## 🛡️ Consejos de seguridad

- Nunca compartas tu contraseña, tu código 2FA ni el secret de respaldo.
- Usá una contraseña larga y única.
- Bloqueá tu computadora cuando te ausentes.

> [!TIP]
> Si sos administrador y querés crear usuarios para tu equipo, seguí la guía [Usuarios y Roles](/admin/docs/guides/USERS_AND_ROLES.md).
