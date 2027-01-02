# BrewHive

*From first pitch to final pour.*

BrewHive is a visual brew log where every batch sits on a shelf in its own vessel and color, bubbling away while it ferments, so tracking brews is fun, immersive and easy. It is built for mead, cider, wine and any other concoction you are making.

It's free, open source and private. There's no account and no tracking, and your brew log stays on your device unless you choose to share or sync it.

### [Start brewing at brewhive.app](https://brewhive.app)

It runs in any modern browser, works offline, and installs like an app on your phone or computer.

<p align="center">
  <img src="docs/img/shelf.gif" width="250" alt="The Batches screen: carboys and fermenters on a shelf, bubbling while they ferment." />
  <img src="docs/img/batch.gif" width="250" alt="A batch page: a bubbling carboy, its gravity and ABV so far, and the next nutrient dose." />
  <img src="docs/img/cellar.gif" width="250" alt="The Cellar: bottles on a shelf, one of them sparkling." />
</p>

## What you can do

**🍯 Brew**
- Follow each batch from planned to bottled, with gravity readings (SG or Brix), additions, tastings and photos on one timeline.
- Watch the ABV and gravity graph as it ferments, and see what to do next.
- Get reminders to feed, rack, stabilize, bottle or taste.
- Rack into several vessels, or split a batch and take each part its own way.

**📖 Plan**
- Save recipes, brew them again in one tap, and keep versions as you improve them.
- Turn a batch you loved into a recipe. BrewHive can write the steps for you from its timeline, which saves you the typing.
- Work out ABV, honey, fruit, backsweetening, priming sugar, nutrients, sulfite and acid with built-in calculators.
- Keep track of ingredients, bottles and gear, what each batch costs, and what to buy next.

**🍾 Enjoy**
- Fill your cellar, rate your bottles, and remember who you gifted them to.
- See your favorites, records and best yeasts in Statistics.

**🐝 Share**
- Send a recipe as a link, a QR code or a picture that's ready to post.
- Find recipes from other brewers in [Public Recipes](https://cloud.brewhive.app/recipes), like your favorites, and add them to your own.

**🎨 Make it yours**
- Pick icons and colors for everything, in a light or dark theme, with the units and currency you use.
- Keep it to a plain brew log with Simple mode, or turn on everything with Advanced.
- Coming from MeadCorner? Bring your whole account with you.

The [changelog](CHANGELOG.md) has every feature in detail.

## Your data is yours

- Your brew log is kept in your browser, on your device. Clearing the browser's site data erases it, so save a backup now and then from *More*.
- Private links are encrypted on your device before they're sent. Links with a preview and public recipes aren't, so that others can read them.
- Sync between devices is optional and encrypted too. It works on your own server today, and is being tested on brewhive.app, where it takes a code.
- On brewhive.app, the shopping list has links that search Amazon, which you can turn off in Settings. As an Amazon Associate I earn from qualifying purchases.

The [privacy page](https://brewhive.app/privacy.html) has the full story.

## What's next

- **Now:** sync and encrypted backups with BrewHive Cloud
- **Next:** iPhone and Android apps
- **Then:** community recipes on Nostr, with tips over Lightning
- **Someday:** AI assistants, smart hydrometers, more import formats and printable labels

Have an idea? [Open an issue](https://github.com/ChuckinBits/BrewHive/issues).

## Run it yourself

You need [Node.js](https://nodejs.org) 22.18 or newer.

```sh
npm install
npm run dev
```

Then open the address it prints. To put it online, or run it with sync and short links on your own server, see [Hosting BrewHive](docs/hosting.md).

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setting up, how the code is organized, and the checks to run.

## Support BrewHive

BrewHive is free and has no ads. If it helps you make something good, you can buy me a honey refill:

[Ko-fi](https://ko-fi.com/chuckinbits) · [GitHub Sponsors](https://github.com/sponsors/ChuckinBits) · [Cash App](https://cash.app/$ChuckinBits) · [Strike](https://strike.me/@chuckinbits) · Lightning: `chuckinbits@strike.me`

## License

[MIT](LICENSE)
