# Quiet Feed

Instagram and X without the parts built to keep you scrolling: no Reels, no
"Suggested for you", no trends.

https://github.com/user-attachments/assets/f65af63b-88bc-4621-a6d5-00b9b3debac3

A 38-second video with no sound: an Instagram feed and an X timeline before
and after four of the lists are added to Brave, then the helper sending a
reel's address back to the feed and stopping at a daily time limit. The pages
in it are sample pages we made up, not the real sites.

**New.** The rules were written and tested on sample pages we made up, and
tried briefly on the real sites; see
[How far it has been checked](#how-far-it-has-been-checked).

**English only, so far.** Some rules find a thing by its English words
("Suggested for you"). With Instagram or X in another language, the
Suggested, Notes, Trends and Who to follow lists miss some or all of what
they hide in English. If you use either site in another language, please
help: see [Other languages](CONTRIBUTING.md#other-languages).

Quiet Feed is not made, endorsed or approved by Instagram, Meta or X. Using
it is your own choice and at your own risk.

## Quick start

In Brave on a computer, about a minute. Quiet Feed hides nothing until you
add a list, and there is one list for each thing to hide: add the ones you
want. Most people start with Reels and Suggested.

**With the helper (easiest).** [Add the helper](#add-the-helper-computers-optional),
open its popup and press **Add** beside a thing to hide. The list's link is
copied and Brave's list settings open: paste it under **Add custom filter
lists** and press Enter. Do the same for each thing you want hidden, then
reload Instagram or X.

**Without it.**

1. Copy this address into Brave's address bar and press Enter:

   ```
   brave://settings/shields/filters
   ```

2. Scroll to **Add custom filter lists**.
3. For each thing you want hidden, copy its link from
   [the table of lists](#choose-what-to-hide) (right-click the link, then
   **Copy link address**), paste it into **Enter filter list URL** and
   press **Add**.
4. Reload Instagram or X.

Each list you add appears on that page with its own switch, so you can turn
one thing back on (stories, say) without touching the rest. Brave keeps the
lists up to date by itself.

On a phone or another browser? [Add the lists](#add-the-lists). Want Reels
and Explore blocked outright, or a daily time limit?
[Add the helper](#add-the-helper-computers-optional).

## What it is

Quiet Feed is two things:

- **Hiding lists.** Plain text lists of things to hide on a page. You add a
  list to your browser by link, once, and the browser does the hiding. Brave
  on a computer looks for a new copy of each list every 24 hours.
- **A helper** for computers, which is optional. It is a small browser
  extension that can turn you away from Instagram's Reels and Explore pages
  and the trending tabs of X's Explore, and keep a daily time limit.
  Everything in it is off until you switch it on.

There is no account, no server of ours and nothing to pay. Each person runs
it in their own browser. Your browser downloads the lists from GitHub, which
sees that request as it sees any download.

## What it does not do

- No rule is aimed at an ad, a Premium offer or a "get the app" promotion,
  and those stay where they are. One exception follows from how hiding
  works: an ad that sits inside something a list hides goes with it, such as
  a promoted trend in the trends box, or a sponsored reel when reels are
  hidden.
- It never clicks, likes, follows, saves or scrolls for you.
- It puts no script of ours inside Instagram's or X's pages. The lists are
  hiding rules that your browser applies. The helper does not look at what
  is on a page; it works from the address of a tab.
- It collects nothing and sends nothing anywhere.

## How far it has been checked

The rules were written against invented sample pages, shaped like the real
ones as far as we knew them, and tried in Brave 1.101 on a Mac.

Tried briefly on the real Instagram and X by the author, in Brave on a Mac;
not checked rule by rule.

| | Checked |
|---|---|
| Lists added by link, in Brave on a computer, on the sample pages | Yes |
| The helper, in Brave and Chromium on a computer, on the sample pages | Yes |
| The lists and the helper on the real Instagram and X | Briefly, by the author, in Brave on a Mac. Not rule by rule |
| Brave on Android or iPhone | Not yet |
| Lists in Chromium with uBlock Origin Lite 2026.1228, on the sample pages | Yes: the same as Brave |
| Lists in Chromium with AdGuard 5.6, on the sample pages | Yes: the same as Brave |
| Chrome and Edge themselves, Firefox, uBlock Origin on Firefox, Safari | Not yet |

A rule that works on a sample page can still miss on the real site, or stop
working when the site changes. If something that should be hidden shows, or
something you wanted is gone, see [When something is wrong](#when-something-is-wrong).

## Add the lists

Every list is added the same way: by its link, from
[the table of lists](#choose-what-to-hide).

### Brave on a computer

The steps of the [Quick start](#quick-start). If the address does not
open, the page is under Settings, then Shields, then Content filtering.
Brave's normal Shields setting (Standard) is enough.

### Brave on Android

1. Copy the link of a list you want from
   [the table of lists](#choose-what-to-hide).
2. In Brave: the three dots, then Settings, then Brave Shields & privacy,
   then Content filtering.
3. Paste the link under custom filter lists and add it.
4. Do the same for each other list you want, then reload Instagram or X.

Not yet tried by us; the menu names may differ a little.

### Brave on iPhone

Not tried. Brave on iPhone has the same Content filtering page under
Brave Shields & Privacy in its settings; whether it applies these lists
there, we do not know.

### Chrome or Edge

Chrome and Edge cannot take a hiding list by themselves; a content blocker
does it for them. Two that can add a list by link, both tried on our sample
pages:

**uBlock Origin Lite** (hides the same things as Brave in our trial)

1. Install uBlock Origin Lite from your browser's extension store.
2. Open `chrome://extensions` (`edge://extensions` in Edge), press
   **Details** on uBO Lite and turn on **Allow user scripts**. Without it,
   uBO Lite cannot apply hiding rules from a list you add.
3. Press uBO Lite's button in the toolbar, then the gears icon (**Open the
   dashboard**), and open **Filter lists**.
4. At the bottom, open **Add filter list…**, paste the link of a list you
   want from [the table of lists](#choose-what-to-hide) and press **Add**.
5. Do the same for each other list you want, then reload Instagram or X.

**AdGuard**

1. Install the AdGuard extension and turn on **Allow user scripts** for it,
   as in step 2 above.
2. Open its settings, then **Filters**, then **Custom**, then **Add custom
   filter**. Paste the link of a list you want from
   [the table of lists](#choose-what-to-hide), press **Next**, then
   **Subscribe**.
3. Do the same for each other list you want, then reload Instagram or X.

Both are ad blockers, so with either installed, ads are blocked too. That is
their doing and your choice; our lists still have no rule aimed at an ad.
uBO Lite took the list's "check daily" line when we added it; we have not
watched either blocker fetch a new copy.

### Firefox with uBlock Origin

Open uBlock Origin's dashboard, go to **Filter lists**, tick **Import...** at
the bottom, paste the link and press **Apply changes**. The lists use rule
forms that uBlock Origin documents, but we have not tried them there yet.

### Choose what to hide

One list for each thing. Add the ones you want; each is added the same way
and can be switched off or removed by itself. New versions of the lists go
out with a release, and your browser picks them up by itself.

| List | Hides | Needs the site in English | Link |
|---|---|---|---|
| Instagram, Reels | The Reels link, the Reels tab on profiles, posts in the feed that are reels, reel tiles on profiles | No | [instagram-reels.txt](https://raw.githubusercontent.com/isstiaung/quiet-feed/live/lists/instagram-reels.txt) |
| Instagram, Stories | The stories row and the rings around profile pictures | No | [instagram-stories.txt](https://raw.githubusercontent.com/isstiaung/quiet-feed/live/lists/instagram-stories.txt) |
| Instagram, Suggested | Posts marked "Suggested for you" and the blocks of accounts to follow | Partly | [instagram-suggested.txt](https://raw.githubusercontent.com/isstiaung/quiet-feed/live/lists/instagram-suggested.txt) |
| Instagram, Notes | The Notes bubbles above your messages | Yes | [instagram-notes.txt](https://raw.githubusercontent.com/isstiaung/quiet-feed/live/lists/instagram-notes.txt) |
| Instagram, Shopping | The Shop link | No | [instagram-shopping.txt](https://raw.githubusercontent.com/isstiaung/quiet-feed/live/lists/instagram-shopping.txt) |
| Instagram, Explore link | The Explore link in the menu. **Computers only**: on a phone the same link is the search button | No | [instagram-explore-link.txt](https://raw.githubusercontent.com/isstiaung/quiet-feed/live/lists/instagram-explore-link.txt) |
| X, Trends | "What's happening", trends, the news box, and everything under the search box on the Explore page. Search stays | Partly | [x-trends.txt](https://raw.githubusercontent.com/isstiaung/quiet-feed/live/lists/x-trends.txt) |
| X, Who to follow | The "Who to follow" box beside the timeline, and, in X's older layout, the "Who to follow" block inside the home timeline | Partly | [x-who-to-follow.txt](https://raw.githubusercontent.com/isstiaung/quiet-feed/live/lists/x-who-to-follow.txt) |

### What the lists can't do

- **Other languages.** Some rules look for English words ("Suggested for
  you") or for a thing by its English name. With the site in
  another language those rules miss. The table above says which lists.
  The words for your language are a welcome contribution:
  [Other languages](CONTRIBUTING.md#other-languages).
- **Other blockers.** The lists were tried in Brave, uBlock Origin Lite and
  AdGuard. A blocker can read a rule differently: an early version of one
  rule hid a whole page in AdGuard and nowhere else. A blocker we have not
  tried should skip the rules it does not know and apply the rest, but we
  cannot promise it.
- **A list can't tell one page of a site from another**, or a label from
  someone's words. Two things follow:
  - With the Reels list on, a reel opened from a direct link may show as an
    empty page.
  - A message or comment that is exactly the words of a label may be hidden
    too: a chat message that says only "Suggestions for you". We do not
    know the real pages well enough to rule out that what is around such a
    message goes with it.
- **A rule knows a thing by its shape, and we have only guessed Instagram's
  shapes.** The stories rule hides a row of profile pictures with story
  rings. A list of people in which someone has a ring could be taken for
  one. The rules leave such a list alone when it has links or times in it
  or sits in a window over the page, but a list built some other way, a
  list of chats for one, could be hidden. If something you need is gone,
  remove that one list and [tell us](#when-something-is-wrong).
- The endless "Suggested posts" at the bottom of Instagram's feed is not cut
  off. No rule form that is safe can do it.
- Videos still play by themselves. Brave has a setting for that, at
  `brave://settings/content/autoplay`. We have not checked how well it works
  on these two sites.

## Add the helper (computers, optional)

The helper works in Brave and other Chromium browsers. It has no script
inside any page and does not look at what is on one. It works from the
address of a tab. All it can do to a tab on Instagram or X is send it
somewhere else; the one other thing it does is open your browser's list
settings in a tab when you press **Add** in its popup. Each thing it does
has its own switch, and every switch is off until you turn it on.

**It can turn you away from some pages.** Each is off until you turn it on:

- Instagram: the Reels page and any single reel, a profile's Reels tab, the
  Explore page, and hashtag, place and keyword pages under Explore. Account
  search stays open.
- X: the trending tabs of Explore. Explore's first page, with the search
  box, stays open.

What "turned away" means depends on how you got there. A page you open
from a link, a bookmark or the address bar is never loaded: you land on the
site's home page instead (or on the profile, for a profile's Reels tab). A
page you reach by pressing something inside the site, such as a reel in a
chat, appears for a moment and then the tab steps back to where you were.

**It keeps a daily time limit.** Off until you turn it on, with a number of
minutes for each site.

- Time counts while a tab of that site is the one in front, in the window
  you are using, and you have touched the keyboard or mouse in the last two
  minutes, or the tab is playing sound.
- Time in messages does not count. Nor do account, settings and sign-in
  pages, including the ones that check it is you. Nothing under those pages
  is ever turned away or loaded again by the helper.
- When the minutes are used, tabs of that site show the helper's own stop
  page, and the site's pages are no longer loaded. The pages that do not
  count stay open.
- The limit starts again at midnight, by your computer's clock.
- Private windows are not covered unless you allow the helper to run in
  them.

**It can open Instagram's Following feed** in place of the home feed. Off to
start. The home feed starts to load, and the helper then moves the tab on.
If Instagram puts the plain home address back, the helper tries twice and
then leaves it. One rough edge: Back from the Following feed lands on the
plain home address and is moved on again, so leaving that way takes three
presses.

Without the helper, and on a phone, a bookmark does the same job:
`https://www.instagram.com/?variant=following`. Whether Instagram keeps
answering that address is up to Instagram.

In a narrow window Instagram's search button leads to its Explore page.
With Explore blocked, the helper opens the search page instead when you
press it.

Your browser will list Instagram and X under the helper's site access.
It needs that to be told a tab's address on those two sites and to turn a
page load away. The same access would let an extension read a tab's title,
which on X can hold a post's words; the helper's code never reads titles,
and has no way to read the page itself.

What it asks the browser for: the address of tabs on Instagram and X, how
wide such a tab is (to tell Instagram's narrow layout), which window is in
front, whether a tab is playing sound, and whether the computer is idle or
locked. What it keeps, in the browser's own storage on your
computer: your settings, today's seconds for each site, which lists you
have pressed **Add** for, and, until you close the browser, two things: the
last address each open tab had on these two sites, so it knows where to step
back to, and which tab it opened for your browser's list settings, so the
next **Add** goes to the same one. It sends nothing anywhere.

To install it:

1. Download
   [quiet-feed-helper.zip](https://github.com/isstiaung/quiet-feed/releases/latest/download/quiet-feed-helper.zip)
   and unzip it somewhere you will keep it.
2. Copy this address into the address bar and press Enter:

   ```
   brave://extensions
   ```

3. Turn on **Developer mode** (top right), press **Load unpacked** and
   choose the unzipped folder.

It does nothing until you switch something on. Open the Extensions menu
(the puzzle piece in the toolbar) and press **Quiet Feed helper**; pin it
there if you want its button in the toolbar. Its popup has a switch for
each kind of page it can block and for the time limit. It also lists every
hiding list with an **Add** button: in Brave it copies the list's link and
opens the page where lists are added, and in other browsers it copies the
link.

It does not update itself. For a new version, replace the folder's contents
and press the reload arrow on the helper's card in `brave://extensions`.

## When something is wrong

Sites change their pages, and a rule that worked last month can miss today.

- **Something that should be hidden shows.** Right-click it, choose Inspect,
  right-click the highlighted line, choose Copy, then Copy outerHTML.
  [Open an issue](https://github.com/isstiaung/quiet-feed/issues/new/choose)
  and paste it, with the name of the list. Remove names and words that are
  not yours first.
- **Something you wanted is gone.** Remove lists one at a time in Brave's
  settings until it comes back, and tell us which list it was.
- **You want out.** Remove the lists in Brave's settings, and remove the
  helper in `brave://extensions`. Nothing else was changed.

## For contributors

See [CONTRIBUTING.md](CONTRIBUTING.md). In short: `npm install`, then
`npm test`. The lists are in `lists/`, the helper in `helper/`, the sample
pages in `samples/`.

## Licence

[MIT](LICENSE).
