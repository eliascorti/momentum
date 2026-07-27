# Momentum

Habit tracker local, minimalista y responsive desarrollado únicamente con HTML,
CSS y JavaScript.

## Funcionalidades

- Hábitos diarios, semanales y por días específicos.
- Hábitos de tipo sí/no y objetivos numéricos.
- Seguimiento diario con estados cumplido, incumplido y omitido.
- Historial editable, calendario heatmap, estadísticas y rachas.
- Categorías, prioridades, búsqueda, filtros y archivo de hábitos.
- Espacios personalizables para agrupar hábitos, como Facultad o Trabajo.
- Creación, edición y eliminación segura de hábitos y espacios.
- Notas diarias, estado emocional y temas claro/oscuro.
- Persistencia completa en `localStorage`.
- Importación y exportación de copias de seguridad en JSON.

## Ejecución local

1. Abrí esta carpeta en Visual Studio Code.
2. Instalá la extensión **Live Server** si todavía no la tenés.
3. Hacé clic derecho sobre `index.html`.
4. Seleccioná **Open with Live Server**.

También puede ejecutarse con cualquier servidor HTTP estático:

```powershell
python -m http.server 8000
```

Luego abrí `http://localhost:8000`.

## Estructura

```text
momentum/
├── index.html
├── style.css
├── app.js
├── .gitignore
└── README.md
```

## Persistencia

Momentum guarda la información en el navegador bajo la clave
`momentum.data`. Los datos pertenecen al perfil y origen del navegador donde
se utiliza la aplicación.

Antes de borrar datos del navegador o cambiar de equipo, exportá una copia JSON
desde **Configuración → Tus datos**.

## Tecnologías

- HTML5
- CSS3
- JavaScript
- Web Storage API
- Notifications API
