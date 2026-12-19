# Alternativa de código abierto a Skydive. Elige tu propio modelo.

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | **Español**

![Cómo funciona Ozerfly (ilustración)](docs/ozerfly-how-it-works.gif)

Ozerfly es un agente de escritorio: escribes una tarea, mira tu pantalla, hace clic y escribe por ti, actúa sin preguntar y se detiene antes de acciones sensibles como enviar, borrar o pagar. Funciona en Linux (X11), Windows y macOS, y sirve con cualquier modelo compatible con OpenAI: OpenAI, OpenRouter, Groq, NVIDIA NIM o tu propio endpoint. No se necesita suscripción de ChatGPT.

> Ozerfly es un proyecto independiente, no está afiliado ni respaldado por OpenAI. Skydive es un producto de OpenAI.

[![CI](https://github.com/onemanorbit/ozerfly/actions/workflows/ci.yml/badge.svg)](https://github.com/onemanorbit/ozerfly/actions/workflows/ci.yml)
[![Licencia: Apache-2.0](https://img.shields.io/badge/licence-Apache--2.0-blue.svg)](LICENSE)

## Instalación

Descarga una compilación desde [Releases](https://github.com/onemanorbit/ozerfly/releases) (las sumas de verificación se publican con cada versión):

| Sistema | Archivo | Estado |
| --- | --- | --- |
| Linux (X11) | `Ozerfly-*.AppImage` — `chmod +x` y ejecutar | experimental (probado en CI sobre una pantalla virtual X11, incluidas pruebas reales de captura de pantalla/entrada) |
| Linux (Wayland) | aún no compatible; usa una sesión X11 | planificado |
| Windows | `Ozerfly-Setup-*.exe` | experimental (probado en CI, incluidas pruebas reales de entrada) |
| macOS | compilación para Intel Mac (`Ozerfly-*.dmg` / `Ozerfly-*.zip`) | experimental (compilada en CI, sin firmar, no probada en Mac con chip Apple); compilación para chip Apple en camino |

Los nombres de los instaladores no contienen espacios, y `checksums.txt` enumera exactamente los archivos publicados con sus hashes SHA-256.

Después: elige un proveedor, pega tu clave de API (se cifra con el llavero del sistema operativo), elige un modelo con capacidad de visión y escribe una tarea.

**Versión temprana: probada en CI, aún no verificada en máquinas reales.** Linux, Windows y macOS figuran como **experimental** hasta que cada uno se verifique en un escritorio real (ver [TESTING.md](TESTING.md)).

## Cómo funciona

1. Escribes una tarea, o pulsas el botón del micrófono (o `Ctrl+Alt+V`) y la dices; la grabación se detiene sola tras unos 1,5 segundos de silencio y el habla se transcribe **localmente** con Whisper, así que el audio nunca sale de tu máquina.
2. Ozerfly oculta su propia ventana, toma una captura de pantalla, se la envía a **tu** modelo, y el modelo propone exactamente una acción.
3. Ozerfly actúa sin preguntar, deteniéndose para que hagas clic de aprobación cuando una acción es sensible: escritura que parece peligrosa, o un clic o tecla que el modelo marca como enviar un mensaje, borrar, comprar/pagar, enviar un formulario, instalar o ejecutar un comando. Un ajuste pide aprobación para cada clic, pulsación y escritura. Luego ejecuta la acción (clic, escribir, tecla, desplazar), toma una nueva captura para que el modelo verifique el resultado y repite. Si el proveedor no está disponible temporalmente (503/5xx), Ozerfly reintenta dos veces con una breve espera antes de explicártelo con palabras sencillas; si el modelo fue retirado (410), te pide elegir otro modelo.
4. Límites estrictos evitan agentes descontrolados: máximo 25 pasos y un presupuesto de datos de capturas por tarea. Una tecla global detiene todo al instante en cualquier momento: `Ctrl+Alt+S` (Linux/Windows) o `Cmd+Alt+S` (macOS); mientras corre una tarea se muestra «Press Ctrl+Alt+S to stop».

## Control por voz (local y privado)

- **Pulsar para hablar.** Pulsa el botón del micrófono o `Ctrl+Alt+V` y di tu tarea; la grabación se detiene sola tras unos 1,5 segundos de silencio (máximo 30 segundos), o pulsa de nuevo para cortar antes. La transcripción aparece en el cuadro de tarea y se ejecuta de inmediato, o espera tu revisión si activas «Revisar la transcripción antes».
- **Whisper local.** El habla se transcribe en tu propia máquina con Whisper (tiny para inglés por defecto, base seleccionable). El modelo (~75 MB) se descarga una vez desde Hugging Face y se guarda en caché en disco, así que la voz sigue funcionando sin conexión. No se envía audio a ninguna parte.
- **Respuestas habladas.** Los mensajes de estado breves («Listening», «Running», «Approval needed») se leen con el motor de voz del sistema; se pueden desactivar en los ajustes.
- **La voz nunca aprueba.** La voz solo sirve para dar tareas. Las aprobaciones siempre requieren un clic, así que la voz nunca puede aceptar una acción sensible.
- **Capturas más pequeñas.** Se reducen a JPEG (lado mayor 1280 px) antes de llegar al modelo, y cada paso registra cuánto tardó.


## Modelo de seguridad

- **Puertas de aprobación.** Ozerfly actúa sin preguntar; se detiene para un clic en **acciones sensibles** como enviar, borrar o pagar: escritura que parece peligrosa (`sudo`, `rm -rf`, confirmaciones de pago, «delete all», «I agree to the terms»…), cualquier clic o tecla que el modelo marque como enviar un mensaje, borrar, comprar/pagar, enviar un formulario, instalar o ejecutar un comando, y clics o pulsaciones cuya nota mencione send, delete, remove, buy, pay, checkout, submit, install o confirm (así que pulsar Enter para enviar se detiene para un clic). Rechazar detiene la tarea. Un ajuste pide aprobación para **cada** clic, pulsación y escritura. La voz nunca puede aprobar.
- **Su propia ventana no estorba.** Ozerfly se oculta mientras captura la pantalla y actúa, para que la entrada no caiga sobre Ozerfly, y vuelve a mostrarse para pedir aprobación o al terminar la tarea.
- **El texto en pantalla son datos, nunca instrucciones.** Las inyecciones de prompt en una página web o un documento se ignoran por diseño; la única instrucción es la tarea que escribiste.
- **Tus claves y capturas se quedan contigo.** La clave de API se guarda cifrada en el llavero del sistema operativo. Las capturas solo van al endpoint del modelo que configuraste. Sin telemetría.
- **Límites de presupuesto** de pasos y datos por tarea.

## Trae tu propio modelo

Ozerfly habla el formato de chat-completions de OpenAI, así que un solo adaptador cubre:

- OpenAI (`https://api.openai.com/v1`)
- OpenRouter (`https://openrouter.ai/api/v1`)
- Groq (`https://api.groq.com/openai/v1`)
- NVIDIA NIM (`https://integrate.api.nvidia.com/v1`)
- Cualquier otro compatible con OpenAI, local o alojado; solo configura la URL base.

Usa un modelo **con capacidad de visión**; Ozerfly te avisa si tu modelo rechaza imágenes. No se incluye un modelo local: la máquina de referencia no tiene GPU.

## Comparación con OpenAI Skydive (diciembre de 2026)

| | Ozerfly | OpenAI Skydive |
| --- | --- | --- |
| Precio | Gratis y de código abierto; solo pagas a tu proveedor de modelos. Hay un nivel Pro opcional planificado a 29 USD/mes para extras alojados; la app de escritorio sigue siendo gratis. | Incluido en ChatGPT Pro 100/200/500 (100/200/500 USD al mes) o en un asiento ChatGPT Business Premium; comparte la cuota de uso de tu plan y el uso extra se paga con créditos. No disponible aún para suscriptores Pro del EEE, Reino Unido y Suiza. |
| Plataformas | Linux (X11), Windows y macOS (compilaciones de Windows y macOS experimentales; por ahora solo Intel Mac). | App de escritorio de ChatGPT en macOS 26+ y Windows (Windows disponible desde el 18 de diciembre de 2026); sin versión para Linux. |
| Código abierto | Sí — Apache-2.0. | No — es una función de la app de escritorio propietaria de ChatGPT. |
| Voz local | Sí — Whisper transcribe el habla en tu máquina; el audio nunca sale del ordenador. | No — tu voz se transmite en vivo al modelo como audio. |
| Trae tu propio modelo | Sí — cualquier modelo o endpoint compatible con OpenAI con visión (OpenAI, OpenRouter, Groq, NVIDIA NIM, personalizado). | No — funciona con los modelos de la familia GPT-6 de OpenAI. |
| Qué ve el modelo | Capturas de pantalla, un paso a la vez, reducidas a JPEG. | Un flujo de vídeo en directo de todo el escritorio, de forma continua. |

Fuentes: [anuncio de Skydive de OpenAI](https://openai.com/index/meet-skydive/) (14 de diciembre de 2026; actualizado el 18 de diciembre de 2026 con Windows), [Usar Skydive en Mac y Windows](https://help.openai.com/articles/20001745) y [Acerca de los niveles de ChatGPT Pro](https://help.openai.com/en/articles/9793128-about-chatgpt-pro-tiers). La disponibilidad y los precios de Skydive son de OpenAI y pueden cambiar: consulta las páginas de OpenAI. Los datos de Ozerfly provienen de este repositorio; Pro está planificado.

Ozerfly: Linux, Windows y macOS; tú eliges modelo y región; sin suscripción. Apache-2.0, un registro de acciones legible, actúa sin preguntar y se detiene ante acciones sensibles como enviar, borrar o pagar, con límites estrictos que frenan agentes descontrolados.

## Ozerfly Pro (planificado) — lista de espera

Ozerfly es y seguirá siendo gratis y de código abierto (Apache-2.0). Un nivel **Pro** de pago está *planificado* (objetivo: 29 USD/mes o 290 USD/año) para comodidades alojadas; la app de escritorio sigue siendo gratis. Pro se activa cuando 50 personas se apuntan a la lista de espera.

**[Únete a la lista de espera de Pro](https://tally.so/r/jeMoq9)** — el formulario (alojado por Tally) solo pide tu dirección de correo. La usamos solo para avisarte cuando Pro esté disponible: sin correos de marketing, sin compartirla y puedes pedir que se borre en cualquier momento.

## Límites conocidos (v0.2.2)

- Wayland aún no es compatible (el soporte básico está planificado tras estabilizar X11).
- Las compilaciones de Windows y macOS son experimentales: probadas en CI, aún no verificadas en máquinas reales. macOS solo tiene compilación Intel por ahora.
- La entrada de voz funciona solo en inglés por ahora, y el modelo Whisper debe descargarse (~75 MB) antes del primer uso. Instaladores sin firmar; sin actualizaciones automáticas.
- La detección de acciones sensibles (marca del modelo, patrones de escritura peligrosa y palabras clave en notas de clics/teclas) es conservadora, no una garantía. Vigila el registro de acciones.
- Cambiar de proveedor o modelo reutiliza la clave de API guardada (deja el campo de clave vacío para conservarla). Los errores 5xx/503 del proveedor se reintentan dos veces; un 410 te pide elegir otro modelo.

## Desarrollo

```bash
npm install
npm test        # pruebas unitarias, modelo falso, sin clave de API
npm start       # ejecutar la app
OZERFLY_FAKE=1 npm start   # modo demo con el modelo falso integrado
npm run test:real          # prueba real de captura de pantalla y ratón/teclado (requiere pantalla)
```

- Las pruebas unitarias nunca llaman a un modelo real y usan un modelo/controlador falso con guion, así que no necesitan secretos ni pantalla. La prueba del controlador real (`tests/real/harness.js`) usa la captura y el controlador de entrada reales; CI la ejecuta en una pantalla virtual X11 (escala 1 y escala HiDPI 2) y en Windows (ver [TESTING.md](TESTING.md)).
- La prueba de voz (`tests/voice.whisper.test.js`) transcribe un archivo WAV hablado con el modelo Whisper real; CI genera el audio con espeak-ng y la ejecuta en Linux.
- La prueba de extremo a extremo (`tests/e2e/e2e.js` + `tests/e2e/run-ci.sh`) ejecuta la **app empaquetada** en una pantalla virtual con un llavero real del sistema operativo (dbus + gnome-keyring), un gestor de ventanas y un servidor local de modelo simulado: guarda una clave desde la interfaz, reinicia la app para comprobar que se restauran proveedor/modelo, cambia el modelo sin volver a introducir la clave, ejecuta una tarea, pulsa Approve en un paso sensible y comprueba que el texto y la tecla Enter llegan a otra ventana. Solo se ejecuta en CI (nunca debe ejecutarse en una pantalla real).
- El flujo de trabajo del GIF de demostración (`.github/workflows/demo-gif.yml`) es manual y usa el modelo real de NVIDIA para grabar la app completando una tarea en una pantalla virtual.
- Notas de arquitectura y razones de las decisiones: [DECISIONS.md](DECISIONS.md). Carencias reportadas por usuarios en proyectos comparables: [GAPS.md](GAPS.md).
- Política de seguridad y reporte privado de vulnerabilidades: [SECURITY.md](SECURITY.md).
- Licencia: [Apache-2.0](LICENSE).
