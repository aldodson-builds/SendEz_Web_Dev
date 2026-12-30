const navToggle = document.getElementById('nav-toggle');
const navLinks = document.getElementById('nav-links');
navToggle.addEventListener('click', () => {
    navToggle.setAttribute('aria-expanded', navLinks.classList.toggle('open'));
});
navLinks.addEventListener('click', () => {
    navLinks.classList.remove('open');
    navToggle.setAttribute('aria-expanded', 'false');
});

const form = document.getElementById('inquiry-form');
const status = document.getElementById('inquiry-status');
form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    status.textContent = 'Sending...';
    try {
        const response = await fetch('/api/inquiry', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(Object.fromEntries(new FormData(form))),
        });
        if (!response.ok) throw new Error(response.status);
        form.reset();
        status.textContent = 'Thank you. Your enquiry has reached our team and we will be in touch.';
    } catch {
        status.textContent = 'Sorry, that did not go through. Please try again, or call +592 624 7729.';
    } finally {
        button.disabled = false;
    }
});
