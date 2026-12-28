# TrueShuffle: An open-source music shuffling web application for Spotify
![alt text](/assets/images/meta-image.jpeg)

## Motivation
After having Spotify play the same 40-50 songs repetitively from a playlist well over 1000 songs, I was done with their shuffle algorithm. TrueShuffle is a completely front-end based web application that interacts with the Spotify API to bring truly unbiased music shuffling to Spotify.

## How to use?
- Go to https://f4nu.github.io/spotify-true-shuffle/
- Enter your Spotify App Client ID (see setup below)
- Connect your Spotify Account
- Choose your desired playlist
- Choose a shuffle
- Hit **Shuffle**: the result overwrites a playlist called **True Shuffle** in your library, which is created the first time
- Play **True Shuffle** in Spotify, with Spotify's own shuffle turned off

You can rename the playlist, but a browser that has not used it yet looks for the original name.

## Shuffles

| Shuffle | Order |
|---|---|
| **True random** | Fisher-Yates, every order is equally likely |
| **Balanced** | Spreads each artist evenly over the playlist |
| **Least recently played first** | Never played songs, then from the oldest play to the newest, shuffled in small stretches |
| **Least played first** | From the fewest plays to the most, random among equals |
| **Spread out by who added them** | Like Balanced, for collaborative playlists |

The two "least" shuffles need your listening history. Spotify only tells apps your latest 50 plays, which are logged each time you open the page. For the rest, request your **Extended Streaming History** on [Spotify's privacy page](https://www.spotify.com/account/privacy/) and import all of its JSON files together. Each import replaces the previous one. The history stays in your browser, so import it on each device you use.

## Setting up your Spotify App

Because Spotify restricts API access to apps in development mode, each user needs to provide their own Client ID. Here's how to create one:

1. Go to [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard/) and log in with your Spotify account (**Premium account required**)
2. Click **Create app**
3. Fill in any name and description you like
4. Under **Redirect URIs**, add: `https://f4nu.github.io/spotify-true-shuffle/`
5. Accept the terms and click **Save**
6. Open the app you just created and click **Settings** — your **Client ID** is shown at the top
7. Paste it into the app when prompted

The Client ID is saved in your browser's local storage. Use the **Forget App ID** link on the connect screen to remove it.

## Differences from the [original repo](https://github.com/kartikk221/spotify-true-shuffle)

| | Original | This fork |
|---|---|---|
| **Auth flow** | Implicit Grant (`response_type=token`) — deprecated by Spotify | Authorization Code + PKCE (`response_type=code`) — works with current Spotify API |
| **Client ID** | Hardcoded | User-provided, stored in localStorage |
| **Shuffle output** | Capped at 100 tracks | Full playlist, up to Spotify's limit of 10,000 tracks |
| **Playback** | Shuffles and immediately starts playback on a Spotify device | Shuffle only — overwrites one playlist that you play from Spotify |
| **Save to playlist** | Capped at 100 tracks per API call (broken for large playlists) | Chunked into 100-track requests (PUT + POST) to handle any playlist size |
| **Shuffles** | One, plus an option to avoid back-to-back tracks added by the same person | Five, see above |

## License
[MIT](./LICENSE)
