/**
 * Every way the app can order a playlist. Each one returns a new array holding exactly the given tracks.
 */
const SHUFFLE_MODES = {
    random: {
        label: 'True random',
        description: 'true random',
        order: (tracks) => shuffle_random(tracks),
    },
    balanced: {
        label: 'Balanced (spread artists out)',
        description: 'artists spread out',
        order: (tracks) => shuffle_spread(tracks, (track) => track.artists?.[0]),
    },
    least_recent: {
        label: 'Least recently played first',
        description: 'least recently played first',
        uses_history: true,
        order: (tracks, get_plays) => shuffle_least_recent(tracks, get_plays),
    },
    least_played: {
        label: 'Least played first',
        description: 'least played first',
        uses_history: true,
        order: (tracks, get_plays) => shuffle_least_played(tracks, get_plays),
    },
    adder: {
        label: 'Spread out by who added them',
        description: 'spread out by who added them',
        order: (tracks) => shuffle_spread(tracks, (track) => track.added_by_id),
    },
};

/**
 * Fisher-Yates: every order is equally likely.
 *
 * @param {Array} tracks
 * @returns {Array}
 */
function shuffle_random(tracks) {
    const result = tracks.slice();
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

/**
 * Shuffles, then spreads each group evenly over the whole playlist and separates neighbours of the same group
 * wherever another group is left to put between them.
 *
 * @param {Array} tracks
 * @param {Function} get_group
 * @returns {Array}
 */
function shuffle_spread(tracks, get_group) {
    const groups = new Map();
    for (const track of shuffle_random(tracks)) {
        const group = get_group(track);
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(track);
    }

    // Give each group's tracks evenly spaced positions between 0 and 1, from a random start and with some jitter
    const placed = [];
    for (const [group, members] of groups) {
        const start = Math.random();
        members.forEach((track, i) => {
            const jitter = (Math.random() - 0.5) * 0.4;
            placed.push({ track, group, position: (i + start + jitter) / members.length });
        });
    }
    placed.sort((a, b) => a.position - b.position);

    // Move a track to any place where it touches neither its own group nor makes two others touch
    const fits = (at, group) => placed[at - 1]?.group !== group && placed[at]?.group !== group;
    for (let i = 1; i < placed.length; i++) {
        if (placed[i].group !== placed[i - 1].group) continue;
        const [moved] = placed.splice(i, 1);
        let target = i;
        for (let distance = 1; distance < placed.length + 1; distance++) {
            if (i + distance <= placed.length && fits(i + distance, moved.group)) target = i + distance;
            else if (i - distance >= 0 && fits(i - distance, moved.group)) target = i - distance;
            if (target !== i) break;
        }
        placed.splice(target, 0, moved);
        // The track that slid into this place still has to be checked
        if (target > i) i--;
    }

    return placed.map(({ track }) => track);
}

/**
 * Never played tracks first in random order, then the rest from the oldest play to the newest.
 * The rest is shuffled in stretches: strict date order would replay old listening sessions song by song.
 *
 * @param {Array} tracks
 * @param {Function} get_plays
 * @returns {Array}
 */
function shuffle_least_recent(tracks, get_plays) {
    const never = [];
    const played = [];
    for (const track of shuffle_random(tracks)) {
        const { last } = get_plays(track);
        if (last) played.push({ track, last });
        else never.push(track);
    }
    played.sort((a, b) => a.last - b.last);

    const result = never;
    const stretch = Math.max(10, Math.ceil(played.length / 20));
    for (let i = 0; i < played.length; i += stretch)
        result.push(...shuffle_random(played.slice(i, i + stretch)).map(({ track }) => track));
    return result;
}

/**
 * From the fewest plays to the most, in random order among tracks with the same number.
 *
 * @param {Array} tracks
 * @param {Function} get_plays
 * @returns {Array}
 */
function shuffle_least_played(tracks, get_plays) {
    return shuffle_random(tracks)
        .map((track) => ({ track, count: get_plays(track).count }))
        .sort((a, b) => a.count - b.count)
        .map(({ track }) => track);
}
