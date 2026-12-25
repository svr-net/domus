document.querySelector('#login').addEventListener('submit', async (event) => {
  event.preventDefault();
  const error = document.querySelector('#error');
  error.textContent = '';
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: event.target.password.value }),
    });
    if (res.ok) location.href = '/';
    else error.textContent = (await res.json()).error;
  } catch {
    error.textContent = 'The house server cannot be reached. Check that you are on the home Wi-Fi.';
  }
});
