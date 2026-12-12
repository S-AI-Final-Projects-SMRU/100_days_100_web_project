# 📚 StudySync

StudySync is a modern and responsive educational landing page designed to provide a seamless learning experience for students and educators. The project features a clean UI, responsive design, interactive sections, and a professional layout built using HTML and CSS.

---

## ✨ Features

* 🎓 Modern educational landing page
* 📱 Fully responsive design
* 🌈 Clean and professional UI
* ⚡ Smooth hover animations and transitions
* 🧩 Feature cards section
* 💬 Testimonials section
* 📧 Newsletter subscription section
* 🔗 Social media integration
* 🖼️ Modern hero section with CTA buttons
* 📌 Sticky navigation bar

---

## 🛠️ Technologies Used

* HTML5
* CSS3
* Font Awesome Icons
* Google Fonts (Inter)

---

## 📂 Project Structure

```bash id="4m2pz8"
├── index.html
├── style.css
├── favicon.png
├── README.md
```

---

## 🚀 Getting Started

### 1️⃣ Clone the Repository

```bash id="pjc9y2"
git clone https://github.com/dhairyagothi/100_days_100_web_project/tree/Main/public/Stydy-Sync.git
```

### 2️⃣ Open the Project

Open the `index.html` file in your browser or serve the directory locally from the repository root:

```bash
./node_modules/.bin/serve public/Stydy-Sync -l tcp://127.0.0.1:4173 --no-clipboard --no-port-switching -L
```

### 3️⃣ Accessibility, Reduced Motion & Regression Check (`R60-T009`)

Source anchors in [index.html](index.html):
- `#p1`, `#p2`, `#p3`: hero eyebrow label, main headline, and supporting description.
- `#p4`: primary `Start Now` CTA link.

[style.css](style.css) honors `@media (prefers-reduced-motion: reduce)` (disabling smooth scrolling, CSS transitions, and hover transforms) and applies explicit `3px solid` `:focus-visible` outlines across links, buttons, and the newsletter email input (`#name`).

Run the Playwright check from the repository root:

```bash
node tests/course/r60-t009.mjs
```

---

## 🎨 Design Highlights

* Glassmorphism-inspired sticky navbar
* Professional color palette
* Reusable CSS variables
* Interactive hover effects
* Elegant card layouts
* Responsive grid system

---

## 📱 Responsive Design

The website is optimized for:

* Desktop 💻
* Tablet 📱
* Mobile Devices 📲

---

## 📸 Sections Included

* Hero Section
* Trusted Brands Section
* Competitive Advantages
* Testimonials
* Newsletter Subscription
* Footer with Quick Links

---

## 🌟 Future Improvements

* Add JavaScript functionality
* Mobile navigation menu
* Dark mode support
* Backend integration for newsletter
* Authentication system
* Dynamic blog section

---

## ⚠️ Notes

* Ensure all image assets are placed correctly in the project directory.
* Font Awesome CDN is required for icons to display properly.

---

## 📄 License

This project is open-source and available under the MIT License.

---

## 👨‍💻 Author

Developed with ❤️ for modern web learning experiences.
