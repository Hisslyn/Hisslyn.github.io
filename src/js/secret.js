// Client-side easter egg only — not real authentication. Password is intentionally visible.
(function () {
    var PASSWORD = 'LuntikxDinulik4Ever';
    var skipBtn = document.getElementById('secret-skip');
    var input = document.getElementById('secret-password');
    var msg = document.getElementById('secret-message');
    var guard = document.getElementById('guard');
    var eyes = document.getElementById('guard-eyes');
    var wrong = 0;

    if (sessionStorage.getItem('secretUnlocked') === 'true') {
        skipBtn.removeAttribute('hidden');
    }

    skipBtn.addEventListener('click', function () {
        window.location.href = 'timer.html';
    });

    function check() {
        if (input.value === PASSWORD) {
            sessionStorage.setItem('secretUnlocked', 'true');
            window.location.href = 'timer.html';
        } else {
            wrong++;
            msg.textContent = 'wrong password :)' + (wrong > 1 ? ' that makes ' + wrong : '');
            input.value = '';
            input.setAttribute('aria-invalid', 'true');
            refuse();
            input.focus();
        }
    }

    document.getElementById('secret-submit').addEventListener('click', check);
    input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') check();
    });

    // The guard watches the pointer, shuts its eyes while you type, and shakes its head at a wrong answer.
    function mood(name) { guard.dataset.mood = name; }

    function refuse() {
        mood('');
        void guard.getBoundingClientRect(); // restarts the shake
        mood('no');
    }

    input.addEventListener('input', function () {
        input.removeAttribute('aria-invalid');
        mood(input.value ? 'polite' : '');
    });
    input.addEventListener('blur', function () {
        if (guard.dataset.mood === 'polite') mood('');
    });

    document.addEventListener('pointermove', function (e) {
        var box = guard.getBoundingClientRect();
        var dx = e.clientX - (box.left + box.width / 2);
        var dy = e.clientY - (box.top + box.height * 0.67);
        var far = Math.max(Math.hypot(dx, dy), 1);
        var reach = Math.min(far / 40, 9);
        eyes.style.transform = 'translate(' + (dx / far * reach).toFixed(1) + 'px,' + (dy / far * reach).toFixed(1) + 'px)';
    });
}());
