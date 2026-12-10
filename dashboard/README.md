# React + Vite

## Guías de carga (paso 4)

El dashboard permite seleccionar una guía opcional al crear/editar un viaje
(PDF, JPG/JPEG o PNG de hasta 10 MiB), consultar y descargar varias guías desde
el detalle, y adjuntar otras a viajes históricos. Son respaldos operativos:
no se emite ni valida documentación oficial.

Al completar un viaje sin guía confirmada, un toast centrado ofrece
**Adjuntar guía**, **Finalizar sin guía** o **Cancelar**. La primera opción abre
un modal exclusivo del archivo. También se comprueba este flujo al elegir
Completado desde el formulario de edición.

La creación del viaje y la subida son operaciones separadas. Si falla el
archivo, el formulario conserva el viaje creado y la clave de reintento: no
repite el POST del viaje. Si una guía ya está confirmada y falla la finalización,
el modal reintenta solamente finalizar. Las selecciones y autorizaciones de
subida viven en memoria; no se guardan archivos/tokens de Storage en localStorage.
Después de recargar o abandonar el formulario, consultar el viaje existente
desde el listado antes de intentar crearlo otra vez.

### Despliegue coordinado

Desplegar primero el backend del paso 3, con los endpoints bajo
`/api/viajes/:id/adjuntos` y la migración ya aplicada. Después desplegar este
frontend. Se conserva `VITE_API_URL`; no agregar ninguna clave secreta de
Supabase al dashboard. Los archivos se envían directamente a la URL firmada,
sin el JWT del backend ni cookies. El backend verifica el contenido antes de
confirmar y emitir enlaces temporales de descarga.

### Verificación local

```bash
npm ci
npm run lint
npm test
npm run build
npm run test:e2e
```

Las pruebas unitarias usan Node.js (recomendado 22/24). Las pruebas de navegador
requieren Google Chrome instalado: Playwright lo ejecuta sin ventana contra
localhost:5175. API y Storage se simulan por completo y la URL de API del
servidor de pruebas se fuerza a local; no se usa la base ni se suben archivos
a producción. El puerto 5175 debe estar libre. Capturas/resultados quedan en
`test-results/`, excluido de git.

No se requiere una migración nueva para este paso. No se implementa borrado de
guías confirmadas: quitar la selección solo retira un archivo aún seleccionado
en el formulario, no elimina documentos ya guardados.

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Babel](https://babeljs.io/) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
