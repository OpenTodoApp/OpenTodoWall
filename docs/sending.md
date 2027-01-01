# Send to Wall from your phone and browser

Nothing is added by itself: Wall shows what arrived, you choose the wall, and press **Add**.

## The apps

With the app for iPhone, iPad or Android, Wall is in the share menu of every other app, for pictures, films, files, links and
text. Without a network they wait on the phone and go by themselves later. They land in the section **From the phone** of the
wall you choose.

The apps are in no store yet. [How to build them](https://github.com/OpenTodoApp/OpenTodoWall/blob/main/mobile/README.md).

## Android, without the app

Open Wall in Chrome and choose **Install** in its menu. From then on Wall is in the phone's share menu, for pictures, links and
text from any app. This needs [https](server.md#https).

Without the app on an iPhone or iPad, **Add to Home Screen** gives you the app, but Safari does not let web apps into the share menu. Paste
instead.

## Browser extension

It is in no store yet. In Chrome, Edge or Brave:

1. Download [`opentodo-wall-extension.zip`](https://github.com/OpenTodoApp/OpenTodoWall/releases/latest/download/opentodo-wall-extension.zip)
   and unzip it into a folder that stays.
2. Open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked** and pick that folder.
3. Its page opens. Write the address of your Wall and press **Save**.

Then right-click a picture, a link, some selected words or the page, and choose **Add to Wall**. The button of the extension, or
<kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>W</kbd>, adds the page you are on. A picture remembers the page it came from.

On a Milanote board the button takes [the whole board](importing.md#milanote).

The extension asks for access to no site and holds no token: it only opens your Wall with what you pressed.

## From anything else

Open `https://<your wall>/add` with any of `title`, `text`, `url` and `picture`, the address of a picture:

```
https://wall.example.com/add?title=Brass%20lamp&url=https%3A%2F%2Fexample.com%2Flamp
```

To add without asking, use [the command line](agents.md#command-line).
