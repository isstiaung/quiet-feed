/**
 * Page shapes the two sample pages don't have, each a way a rule could hide
 * too much. Nobody has seen these on the real sites; they came out of reviews
 * that asked "what if the page were built like this?". Each one names a list,
 * a piece of page, and the ids that must still be visible with the list on.
 * `hide` lists ids that must be gone, so a shape cannot pass by matching nothing.
 */
'use strict';

module.exports = [
  {
    name: 'the feed and the "See All" line share one box',
    list: 'instagram-suggested.txt',
    html: '<main><div id="box"><div><a href="/explore/people/">See All</a></div><article id="post"><header>alice</header><p>hello</p></article></div></main>',
    stay: ['box', 'post'],
  },
  {
    name: 'the suggestions share a box with the account switcher and the footer',
    list: 'instagram-suggested.txt',
    html: '<main><div id="right"><div><a href="/explore/people/">See All</a></div><div id="switcher">me</div><nav id="footer">About</nav></div></main>',
    stay: ['right', 'switcher', 'footer'],
  },
  {
    name: 'the suggestions in a box of their own',
    list: 'instagram-suggested.txt',
    html: '<main><div id="right"><div id="switcher">me</div><div id="sugg"><div><a href="/explore/people/">See All</a></div><div>bob</div></div></div></main>',
    stay: ['right', 'switcher'],
    hide: ['sugg'],
  },
  {
    name: 'a followers window where one person has a story ring',
    list: 'instagram-stories.txt',
    html: '<main></main><div role="dialog"><ul id="followers"><li id="f1"><canvas width="32" height="32"></canvas><span>bob</span></li><li id="f2"><span>carol</span></li></ul></div>',
    stay: ['followers', 'f1', 'f2'],
  },
  {
    name: 'search results where one account has a story ring',
    list: 'instagram-stories.txt',
    html: '<main><div role="list" id="results"><a href="/bob/" id="r1"><canvas width="32" height="32"></canvas>bob</a><a href="/carol/" id="r2">carol</a></div></main>',
    stay: ['results', 'r1', 'r2'],
  },
  {
    name: 'a link to someone\'s Reels tab typed into a chat, beside a shared reel',
    list: 'instagram-reels.txt',
    html: '<main><header id="who">bob</header><div id="chat"><div id="m1"><a id="typed" href="https://www.instagram.com/alice/reels/">instagram.com/alice/reels</a></div><div id="m2"><a id="shared" href="/reel/x1/"><img alt=""></a></div></div></main>',
    stay: ['chat', 'm1', 'typed', 'm2', 'shared'],
  },
  {
    name: 'a post that names an account called "reel"',
    list: 'instagram-reels.txt',
    html: '<main><article id="post"><p>thanks <a href="/reel/">@reel</a></p></article></main>',
    stay: ['post'],
  },
  {
    name: 'a picture beside the words "Your note" in a list of chats',
    list: 'instagram-notes.txt',
    html: '<main><div id="threads"><div id="row"><img alt=""><span>Your note</span></div><a href="/direct/t/1/" id="t1">alice</a></div></main>',
    stay: ['threads', 'row', 't1'],
  },
  {
    name: 'a picture beside the words "Your note" among messages',
    list: 'instagram-notes.txt',
    html: '<main><div id="chat"><div id="msg"><img alt=""><span>Your note</span></div><div id="m2">hi <time>1h</time></div></div></main>',
    stay: ['chat', 'msg', 'm2'],
  },
  {
    name: 'X puts every box beside the timeline inside one box',
    list: 'x-trends.txt',
    html: '<aside><section id="wrap"><section id="offer"><a href="/i/premium_sign_up">Subscribe</a></section><section id="news"><a href="/i/trending/1">news</a></section><section id="wtf"><a href="/i/connect_people">Show more</a></section><nav id="footer">About</nav></section></aside>',
    stay: ['wrap', 'offer', 'wtf', 'footer'],
    hide: ['news'],
  },
  {
    name: 'X puts every box beside the timeline inside one box (Who to follow)',
    list: 'x-who-to-follow.txt',
    html: '<aside><section id="wrap"><section id="offer"><a href="/i/premium_sign_up">Subscribe</a></section><section id="news"><a href="/i/trending/1">news</a></section><section id="wtf"><a href="/i/connect_people">Show more</a></section><nav id="footer">About</nav></section></aside>',
    stay: ['wrap', 'offer', 'news', 'footer'],
    hide: ['wtf'],
  },
  {
    name: 'a list of followers on X, each with a Follow button',
    list: 'x-who-to-follow.txt',
    html: '<main><ul id="people"><li id="p1"><a href="/bob">bob</a><button type="button" aria-label="Follow @bob">Follow</button></li></ul></main>',
    stay: ['people', 'p1'],
  },
  {
    name: 'a grid of posts sits inside one article, and one of them is a reel',
    list: 'instagram-reels.txt',
    html: '<main><article id="grid"><a href="/p/one/" id="t1"><img alt=""></a><a href="/reel/two/" id="t2"><img alt=""></a><a href="/p/three/" id="t3"><img alt=""></a></article></main>',
    stay: ['grid', 't1', 't2', 't3'],
  },
  {
    name: 'the "Suggestions for you" words sit straight in the column that holds the posts',
    list: 'instagram-suggested.txt',
    html: '<main><div id="column"><span>Suggestions for you</span><article id="post"><p>hello</p></article></div></main>',
    stay: ['column', 'post'],
  },
];
