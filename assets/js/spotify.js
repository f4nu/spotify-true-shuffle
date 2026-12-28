async function SpotifyAPI(token) {
    // Initialize the object for containing the Spotify API properties and methods
    const instance = {
        _with_pagination: null,
        _fetch: null,
        _api_request: null,
        _parse_track: null,
        _cache: {
            tracks: {},
            profile: null,
            playlists: null,
            devices: null,
        },
        _constants: {
            API_BASE: 'https://api.spotify.com/v1',
            LIKED_SONGS_PLAYLIST_ID: 'user_saved_tracks',
            TOKEN: token,
        },
        play_tracks: null,
        get_profile: null,
        get_devices: null,
        get_playlists: null,
        get_liked_tracks: null,
        get_recently_played: null,
        create_playlist: null,
        get_playlist_tracks: null,
        set_playback_shuffle: null,
        set_playlist_tracks: null,
        set_playlist_description: null,
    };

    // Define the method for performing a single HTTP request to Spotify API
    instance._fetch = async ({ method, endpoint, body, timeout }) => {
        // Destructure the required constants
        const { API_BASE, TOKEN } = instance._constants;

        // Create an abort controller instance with a timeout to trigger it
        const controller = new AbortController();
        const _timeout = setTimeout(() => controller.abort(), timeout * 1000);

        // Perform the fetch request to Spotify API
        const { signal } = controller;
        const response = await fetch(`${API_BASE}${endpoint}`, {
            method,
            headers: {
                authorization: `Bearer ${TOKEN}`,
                'content-type': 'application/json',
            },
            body,
            signal,
        }).finally(() => clearTimeout(_timeout));
        log('SPOTIFY_API', `${response.status} ${method} ${endpoint}`);
        return response;
    };

    // Define the method for making API requests to Spotify API, which throws if Spotify refuses the request
    instance._api_request = async ({ method = 'GET', endpoint, body, timeout = 15, json = true }) => {
        let response = await instance._fetch({ method, endpoint, body, timeout });

        // Renew the access token once if it has expired since the page was loaded
        if (response.status === 401) {
            const token = await auth_refresh_access_token();
            if (token) {
                instance._constants.TOKEN = token;
                response = await instance._fetch({ method, endpoint, body, timeout });
            }
        }

        // Wait as long as Spotify asks for when it is rate limiting us, unless that is unreasonably long
        for (let i = 0; i < 3 && response.status === 429; i++) {
            const seconds = parseInt(response.headers.get('retry-after')) || 5;
            if (seconds > 60) break;
            await async_wait(seconds * 1000);
            response = await instance._fetch({ method, endpoint, body, timeout });
        }

        if (!response.ok) {
            const reason = await response
                .json()
                .then(({ error }) => error?.message)
                .catch(() => '');
            throw new Error(`Spotify answered ${response.status}${reason ? `: ${reason}` : ''}`);
        }

        // Resolve the response as a JSON object if specified by caller
        return json ? response.json() : response;
    };

    // Define the method for performing pagination based operations
    instance._with_pagination = async ({ request, limit = 50, delay = 0, cursor = 0 }) => {
        // Retrieve the initial batch of items
        const { items, next } = await request({ limit, offset: cursor });

        // Ensure we have a valid pagination request
        if (items === undefined && next === undefined)
            throw new Error('SpotifyAPI._with_pagination(): No items or next page found.');

        // Retrieve the items and determine if there are more pages to retrieve
        if (typeof next == 'string') {
            // Wait for the delay before making the next request
            await async_wait(delay);

            // Retrieve the next page of playlists
            const more_items = await instance._with_pagination({ request, limit, delay, cursor: cursor + limit });

            // Concatenate the items from the initial request and the next page
            if (Array.isArray(more_items)) return items.concat(more_items);
        }

        // Return the final array of items
        return items;
    };

    // Define a method for parsing a track object
    // Playlists hold their track under "item", which used to be "track" and still is for liked songs
    instance._parse_track = ({ item, track = item, added_by }, index) => ({
        index,
        id: track?.id,
        uri: track?.uri,
        name: track?.name,
        local: track?.uri?.startsWith('spotify:local:'),
        image: track?.album?.images?.[0]?.url,
        artists: track?.artists?.map?.(({ name }) => name),
        added_by_id: added_by?.id,
    });

    // Define the method for retrieving the user's profile
    instance.get_profile = async (options = {}) => {
        // Resolve from cache if specified
        const { cache = true } = options;

        // Resolve from cache if specified and available
        if (cache && instance._cache.profile) return instance._cache.profile;

        // Retrieve the user's profile from the Spotify API
        instance._cache.profile = await instance._api_request({
            endpoint: '/me',
        });

        return instance._cache.profile;
    };

    // Define the method for retrieving the user's available devices
    instance.get_devices = async (options = {}) => {
        // Resolve from cache if specified
        const { cache = true } = options;

        // Resolve from cache if specified and available
        if (cache && instance._cache.devices) return instance._cache.devices;

        // Retrieve the user's devices from the Spotify API
        const { devices } = await instance._api_request({
            endpoint: '/me/player/devices',
        });

        // Convert the devices array to an object
        instance._cache.devices = {};
        devices.forEach((device) => (instance._cache.devices[device.id] = device));
        return instance._cache.devices;
    };

    // Define the method for retrieving the user's playlists
    instance.get_playlists = async (options = {}) => {
        // Destructure the required parameters from the options object
        const { cache = true, limit = 50, delay = 0, offset = 0 } = options;

        // Resolve from cache if specified
        if (cache && instance._cache.playlists) return instance._cache.playlists;

        // Retrieve the user's playlists from the cache if specified
        const playlists = await instance._with_pagination({
            limit,
            delay,
            cursor: offset,
            request: ({ limit, offset }) =>
                instance._api_request({
                    endpoint: `/me/playlists?limit=${limit}&offset=${offset}`,
                }),
        });

        // Convert the devices array to an object
        instance._cache.playlists = {};
        playlists.filter(Boolean).forEach((playlist) => {
            // The number of songs is under "items", which used to be "tracks"
            playlist.total = (playlist.items ?? playlist.tracks)?.total ?? 0;

            // Add a property called 'me' which will signify if the owner is self
            playlist.owner.me = playlist.owner.id === instance._cache.profile.id;
            instance._cache.playlists[playlist.id] = playlist;
        });
        return instance._cache.playlists;
    };

    // Define the method for retrieving the user's liked tracks
    instance.get_liked_tracks = async (options = {}) => {
        // Desctructure the required parameters from the options object
        const { LIKED_SONGS_PLAYLIST_ID } = instance._constants;
        const { cache = true, limit = 50, delay = 0, offset = 0, count = false, on_progress } = options;

        // Retrieve the user's liked tracks from Spotify API
        if (count) {
            // Only retrieve the first page of liked tracks
            const { total } = await instance._api_request({
                endpoint: '/me/tracks?limit=1&offset=0', // Only retrieve the first page with 1 track
            });

            // Return the total number of liked tracks
            return total;
        } else {
            // Resolve from cache if specified
            if (cache && instance._cache.tracks[LIKED_SONGS_PLAYLIST_ID])
                return instance._cache.tracks[LIKED_SONGS_PLAYLIST_ID];

            // Retrieve the liked tracks with pagination
            const tracks = await instance._with_pagination({
                limit,
                delay,
                _offset: offset,
                request: async ({ limit, offset }) => {
                    // Retrieve the tracks for this props request
                    const tracks = await instance._api_request({
                        endpoint: `/me/tracks?limit=${limit}&offset=${offset}`,
                    });

                    // Invoke the progress callback if one is specified for updating the progress
                    if (typeof on_progress == 'function') on_progress(offset + limit, tracks.total);

                    // Return the tracks
                    return tracks;
                },
            });

            // Process and sanitize the tracks and cache the playlist tracks
            instance._cache.tracks[LIKED_SONGS_PLAYLIST_ID] = tracks.map(instance._parse_track);

            // Return the playlist tracks
            return instance._cache.tracks[LIKED_SONGS_PLAYLIST_ID];
        }
    };

    // Define the method for retrieving playlist tracks
    instance.get_playlist_tracks = async (playlist_id, options = {}) => {
        // Destructure the required parameters from the options object
        const { cache = true, limit = 50, delay = 0, offset = 0, on_progress } = options;

        // Check and resolve from memory cache if available
        if (cache && instance._cache.tracks[playlist_id]) return instance._cache.tracks[playlist_id];

        // Retrieve the playlist items with pagination
        const tracks = await instance._with_pagination({
            limit,
            delay,
            _offset: offset,
            request: async ({ limit, offset }) => {
                // Retrieve the tracks for this props request
                const tracks = await instance._api_request({
                    endpoint: `/playlists/${playlist_id}/items?limit=${limit}&offset=${offset}`,
                });

                // Invoke the progress callback if one is specified
                if (typeof on_progress == 'function') on_progress(offset + limit, tracks.total);

                // Return the tracks
                return tracks;
            },
        });

        // Process and sanitize the tracks and cache the playlist tracks
        instance._cache.tracks[playlist_id] = tracks.map(instance._parse_track);

        // Return the playlist tracks
        return instance._cache.tracks[playlist_id];
    };

    // Define the method for updating the playback shuffle
    instance.set_playback_shuffle = async (device_id, enabled = false) => {
        // Make an API request to Spotify to update playback shuffle state
        const response = await instance._api_request({
            method: 'PUT',
            endpoint: `/me/player/shuffle?device_id=${device_id}&state=${enabled ? 'true' : 'false'}`,
            json: false,
        });

        // Match the request's HTTP status code to one of the possible scenarios
        switch (response.status) {
            // Spotify has changed the return code from 204 to 200?
            // I'll keep the dual case incase they decide to revert the change.
            case 204: case 200:
                return true;
            case 403:
                return false;
            default:
                throw new Error(`Invalid HTTP Status Code ${response.status}`);
        }
    };

    // Define the method for playing tracks with uris
    instance.play_tracks = async (device_id, options = {}) => {
        // Destructure the required parameters from the options object
        const { context_uri, uris, offset, position_ms } = options;

        // Make an API request to Spotify to play the specified tracks
        const response = await instance._api_request({
            method: 'PUT',
            endpoint: `/me/player/play?device_id=${device_id}`,
            json: false,
            body: JSON.stringify({
                context_uri,
                uris,
                offset,
                position_ms,
            }),
        });

        // Match the request's HTTP status code to one of the possible scenarios
        switch (response.status) {
            case 204:
                return true;
            default:
                throw new Error(`Invalid HTTP Status Code ${response.status}`);
        }
    };

    // Define the method for creating a Spotify playlist
    instance.create_playlist = async (name, options = {}) => {
        // Destructure the required parameters from the options object
        const { description, public } = options;

        // Make an API request to Spotify to create the playlist
        return await instance._api_request({
            method: 'POST',
            endpoint: '/me/playlists',
            body: JSON.stringify({
                name,
                description,
                public,
            }),
        });
    };

    // Define the method for retrieving the latest plays, of which Spotify returns 50 at most
    instance.get_recently_played = async () => {
        const { items } = await instance._api_request({
            endpoint: '/me/player/recently-played?limit=50',
        });
        return items;
    };

    // Define the method for updating a playlist's description
    instance.set_playlist_description = async (playlist_id, description) => {
        await instance._api_request({
            method: 'PUT',
            endpoint: `/playlists/${playlist_id}`,
            json: false,
            body: JSON.stringify({ description }),
        });
    };

    // Define the method for setting/updating a playlist's tracks
    instance.set_playlist_tracks = async (playlist_id, track_uris, on_progress) => {
        const chunk_size = 100;

        // PUT the first chunk — this replaces the playlist's existing tracks
        await instance._api_request({
            method: 'PUT',
            endpoint: `/playlists/${playlist_id}/items`,
            body: JSON.stringify({ uris: track_uris.slice(0, chunk_size) }),
        });

        // POST remaining chunks one at a time — each appends to the playlist
        for (let i = chunk_size; i < track_uris.length; i += chunk_size) {
            if (typeof on_progress == 'function') on_progress(i, track_uris.length);
            await instance._api_request({
                method: 'POST',
                endpoint: `/playlists/${playlist_id}/items`,
                body: JSON.stringify({ uris: track_uris.slice(i, i + chunk_size) }),
            });
        }
    };

    // Retrieve the profile from Spotify to validate the provided token
    await instance.get_profile();
    return instance;
}
