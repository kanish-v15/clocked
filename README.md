# Clocked

A social feed for discipline. The only thing you can post is proof you showed up.

Clock in your workout. Skip it, and your friends' coaches have you clocked.

It tracks exercise, sleep, food, weight, focus and any habit you add. Story rings show which friends have clocked in today. Squads of 3 to 5 friends run challenges with stakes, duels and a shared health bar. A tough-love coach, Sarge, pushes you, calls in a friend when you're about to miss, and posts a nightly debrief to the squad.

## Status

Steps 1 to 10 of the build plan are built and tested on a computer: sign-in, setup, Clock in, posts and the feed, story rings, squads with challenges, duels and bounties, Sarge on Claude, the nightly debrief, streaks and ranks, and settings. Nothing has run on a real phone yet. That needs the accounts in [docs/app-setup.md](docs/app-setup.md). The iPhone notification test is still at `/push-test`, with setup steps in [docs/push-test.md](docs/push-test.md).

- [design/prototype.html](design/prototype.html): the whole app as it will ship, from sign-in to the end of a challenge, on phone and laptop. Download it and open it in a browser. A panel beside the phone plays your friends, your inbox and the clock, so you can walk through a full day.
- [docs/decisions.md](docs/decisions.md): what is decided.
- [docs/build-plan.md](docs/build-plan.md): the order the real app gets built in, starting with the iPhone notification test.
- [docs/app-setup.md](docs/app-setup.md): the Supabase, Resend and Vercel settings the app needs.
- [docs/research.md](docs/research.md): the market research behind it.

## The coach's limits

The coach is hard on effort and never on bodies or food. It stops the tough act when someone sounds distressed.

## License

[AGPL-3.0](LICENSE)
