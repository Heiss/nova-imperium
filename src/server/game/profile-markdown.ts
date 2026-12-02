// The text of a guild profile as HTML (#68, #337 Q41, #623): markdown-it with
// raw HTML off, bare addresses left as text and images off, so a tag typed by
// a player comes out as text. A link stays allowed (owner, 2026-12-01, #623)
// but is the player's, not the game's: it opens in a new tab, tells the search
// engines and the target nothing (`nofollow noopener noreferrer ugc`) and is
// marked as external.
import MarkdownIt from 'markdown-it';

/** What a link of a profile says about itself: not endorsed, user content, no opener, no referrer. */
export const LINK_REL = 'nofollow noopener noreferrer ugc';

const markdown = new MarkdownIt({ html: false, linkify: false }).disable(
  'image',
);

const open =
  markdown.renderer.rules.link_open ??
  ((tokens, idx, options, _env, self) =>
    self.renderToken(tokens, idx, options));

markdown.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const link = tokens[idx]!;
  link.attrSet('rel', LINK_REL);
  link.attrSet('target', '_blank');
  link.attrSet('class', 'external');
  return open(tokens, idx, options, env, self);
};

/** The HTML of a guild's profile text. */
export const renderProfile = (text: string): string => markdown.render(text);
