/**
 * Logs specified message to console in an organized log message
 *
 * @param {String} logger
 * @param {String} message
 */
function log(logger = 'SYSTEM', message) {
    let dt = new Date();
    let timeStamp = dt.toLocaleString([], { hour12: true, timeZone: 'America/New_York' }).replace(', ', ' ').split(' ');
    timeStamp[1] += ':' + dt.getMilliseconds().toString().padStart(3, '0') + 'ms';
    timeStamp = timeStamp.join(' ');
    console.log(`[${timeStamp}][${logger}] ${message}`);
}

/**
 * Returns a Promise which is resolved after the specified amount of milliseconds.
 *
 * @param {Number} milliseconds
 * @returns {Promise<void>}
 */
async function async_wait(milliseconds) {
    return new Promise((resolve, _) => setTimeout((r) => r(), Math.max(1, milliseconds), resolve));
}

/**
 * Generates and returns a random hexadecimal string of the given size.
 *
 * @param {Number} size
 * @returns {String}
 */
function random_string(size) {
    return [...Array(Math.max(1, size))].map(() => Math.floor(Math.random() * 16).toString(16)).join('');
}

/**
 * Returns a boolean specifying whether local storage is supported.
 *
 * @returns {Boolean}
 */
function local_storage_supported() {
    try {
        localStorage.setItem('ls_test', 'true');
        localStorage.removeItem('ls_test');
        return true;
    } catch (err) {
        return false;
    }
}

/**
 * Returns a clamped/truncated string of the specified length.
 *
 * @param {String} string
 * @param {Number} length
 * @param {String=} trail
 * @returns {String}
 */
function clamp_string(string, length, trail = '...') {
    return string.length > length ? string.substring(0, length) + trail : string;
}

/**
 * Escapes text so that it can be placed inside HTML.
 *
 * @param {String} text
 * @returns {String}
 */
function escape_html(text) {
    const element = document.createElement('div');
    element.textContent = text;
    return element.innerHTML.replaceAll('"', '&quot;');
}
