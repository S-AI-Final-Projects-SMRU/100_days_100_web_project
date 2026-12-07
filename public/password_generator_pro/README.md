# 🔐 Password Generator Pro

Password Generator Pro is a modern web application that helps users generate strong, secure, and customizable passwords instantly. It allows users to create passwords based on selected criteria such as length, uppercase letters, lowercase letters, numbers, and special characters to improve online security.

---

## ✨ Features

- 🔐 Generate secure random passwords
- 🔢 Adjustable password length
- 🔠 Include uppercase letters
- 🔡 Include lowercase letters
- 🔢 Include numbers
- ✨ Include special characters
- 📋 One-click copy to clipboard
- 📱 Responsive and user-friendly interface

---

## 🛠️ Technologies Used

- HTML5
- CSS3
- JavaScript (ES6)

---

## 📂 Project Structure

```text
password_generator_pro/
│
├── index.html
├── style.css
├── script.js
├── assets/
└── README.md
```

---

## 🚀 Installation

Clone the repository

```bash
git clone <repository-url>
```

Navigate to the project

```bash
cd password_generator_pro
```

Run locally

- Open `index.html`
- OR use Live Server in Visual Studio Code

---

## ▶️ Usage

1. Open the application.
2. Select the desired password length.
3. Choose character options (uppercase, lowercase, numbers, symbols).
4. Click **Generate Password**.
5. Copy the generated password using the copy button.

---

## 🎯 Features Demonstrated

- Random Password Generation
- JavaScript DOM Manipulation
- Clipboard API
- User Input Validation
- Responsive Design

---

## 🔮 Future Enhancements

- Password strength meter
- Password history
- Pronounceable password mode
- Passphrase generator
- Dark mode
- Export generated passwords
- Password breach checking

---

## 🧪 Regression Testing (R60-T005)

Source anchors inspected in [index.html](index.html):
- `#themeToggle`: header button (`☀️`) positioned in `.topbar` (currently renders without a theme-toggle handler in [script.js](script.js); Dark mode remains listed under Future Enhancements).
- `#uppercase`, `#lowercase`, `#numbers` (plus `#symbols`): character-set checkboxes inside `.checks` controlling `generatePassword()`.

Run the deterministic Playwright regression check from the repository root:

```bash
node tests/course/r60-t005.mjs
```

The test starts a local `serve` instance on `public/password_generator_pro`, blocks non-local network requests, locks viewport/font fixtures, stubs `crypto.getRandomValues`, `Math.random`, `Date.now`, and `navigator.clipboard.writeText`, and verifies that two fresh browser contexts produce identical DOM states and generated passwords with zero page or console errors.

---

## 🤝 Contributing

Contributions are welcome.

1. Fork the repository.
2. Create a feature branch.
3. Commit your changes.
4. Push your branch.
5. Open a Pull Request.

---

## 📄 License

This project is part of the **100 Days 100 Web Projects** repository and is intended for educational purposes.