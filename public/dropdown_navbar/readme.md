# Premium E-Commerce Dashboard with Dropdown Navigation

This project features a modern, high-performance, and responsive e-commerce homepage with a sophisticated dropdown-based navigation system. Built with HTML5, Tailwind CSS, and Vanilla JavaScript, it demonstrates a premium UI/UX with glassmorphism effects and smooth interactive transitions.

## Features

- **Premium UI/UX**: Modern dashboard-style design with glassmorphism, soft shadows, and vibrant gradients.
- **Advanced Navigation**: Sticky navbar with multi-level dropdowns for categories like Grocery, Mobile, Fashion, etc.
- **Section-Link Integration**: Seamless smooth-scroll navigation that connects navbar items directly to homepage sections.
- **Responsive Layout**: Optimized for all devices with a mobile-friendly hamburger menu.
- **Interactive UI**: Hover states, micro-animations, and active section highlighting during scroll.
- **Real Content**: Structured sections for Hero, Categories, Featured Products, and detailed category previews.

## Technologies Used

- **HTML5**: Semantic structure.
- **Tailwind CSS**: Rapid, modern styling and responsive utilities.
- **Vanilla JavaScript**: Interactive dropdowns, scroll logic, and mobile menu handling.
- **Google Fonts**: "Plus Jakarta Sans" for premium typography.

## Getting Started

Simply open `index.html` in any modern web browser to experience the dashboard. No build steps are required as it uses the Tailwind CDN for immediate evaluation.

## Feature-Support Fallback & Testing (R60-T006)

Source anchors in [index.html](index.html):
- `#navbar`: sticky top navigation bar using CSS `@supports ((backdrop-filter: blur(12px)) or (-webkit-backdrop-filter: blur(12px)))` for frosted glass surfaces, falling back to solid high-contrast backgrounds when `backdrop-filter` or the external Tailwind CDN is unavailable.
- `#grocery`, `#grocery-dd`, `#mobile` (and sibling category buttons/menus): dropdown triggers and panels with `aria-expanded` / `aria-controls` state and built-in CSS fallbacks so menus stay hidden until clicked even offline.
- `#feature-fallback-notice`: status banner that stays hidden when Tailwind and `backdrop-filter` are supported, and displays explicit fallback details when either is unavailable.

Run the automated Playwright check from the repository root (covers both `feature-present` and `feature-absent` paths):

```bash
node tests/course/r60-t006.mjs
```

Developed as part of the 100 Days 100 Web Projects challenge.
