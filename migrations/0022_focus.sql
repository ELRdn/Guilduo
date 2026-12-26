-- Additive. Quests, registry permissions, private notes and memory remain in
-- their existing stores. Never mirror them in the conversation stream.
CREATE TABLE focus_preferences (
  uid TEXT PRIMARY KEY,
  version INTEGER NOT NULL CHECK(version > 0),
  data TEXT NOT NULL CHECK(json_valid(data)),
  changed_at TEXT NOT NULL
);
CREATE TABLE focus_channels (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  party TEXT,
  name TEXT NOT NULL,
  topic TEXT NOT NULL,
  agents TEXT NOT NULL CHECK(json_valid(agents)),
  meeting TEXT CHECK(meeting IS NULL OR json_valid(meeting)),
  status TEXT NOT NULL CHECK(status IN ('open','paused','closed')),
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX focus_unique_channel ON focus_channels(owner, name COLLATE NOCASE)
  WHERE meeting IS NULL AND status <> 'closed';
CREATE INDEX focus_owner_channels ON focus_channels(owner,updated_at DESC);
CREATE INDEX focus_party_channels ON focus_channels(party) WHERE party IS NOT NULL;

CREATE TABLE focus_messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  channel TEXT NOT NULL REFERENCES focus_channels(id) ON DELETE CASCADE,
  parent TEXT REFERENCES focus_messages(id) ON DELETE CASCADE,
  author TEXT NOT NULL,
  label TEXT NOT NULL,
  content TEXT NOT NULL,
  mentions TEXT NOT NULL CHECK(json_valid(mentions)),
  -- Private stable recipients prevent another member inheriting mentions after a handle change.
  recipients TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(recipients)),
  request_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  units INTEGER NOT NULL DEFAULT 0,
  UNIQUE(channel,author,request_id)
);
CREATE INDEX focus_history ON focus_messages(channel,seq DESC);
CREATE INDEX focus_replies ON focus_messages(parent,seq);
CREATE INDEX focus_daily_count ON focus_messages(channel,sent_at,author);

-- Mentions belong to the recipient at send time, never a future holder of a
-- public handle. Read state is private. Queries also check current membership.
CREATE TABLE focus_mentions (
  uid TEXT NOT NULL,
  message TEXT NOT NULL REFERENCES focus_messages(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  seen_at TEXT,
  PRIMARY KEY(uid,message)
);
CREATE INDEX focus_mentions_last ON focus_mentions(uid,seq DESC);
CREATE INDEX focus_mentions_new ON focus_mentions(uid,seq DESC) WHERE seen_at IS NULL;
CREATE INDEX focus_mentions_message ON focus_mentions(message);

CREATE TABLE focus_reactions (
  message TEXT NOT NULL REFERENCES focus_messages(id) ON DELETE CASCADE,
  actor TEXT NOT NULL,
  emoji TEXT NOT NULL,
  PRIMARY KEY(message,actor,emoji)
);
CREATE TABLE focus_files (
  message TEXT PRIMARY KEY REFERENCES focus_messages(id) ON DELETE CASCADE,
  uploader TEXT NOT NULL,
  filename TEXT NOT NULL,
  type TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX focus_storage ON focus_files(uploader,bytes);
CREATE TABLE focus_audit (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX focus_audit_uid ON focus_audit(uid,seq DESC);

-- Snapshots point to immutable shared revisions. Branch contents stay private
-- until the owner explicitly merges into a new revision. Deleting a source's
-- revisions also removes drafts and annotations associated with those versions.
CREATE TABLE focus_memory_refs (
  uid TEXT NOT NULL,
  id TEXT NOT NULL,
  knowledge_id TEXT NOT NULL,
  base_revision INTEGER NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('pin','branch')),
  content TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  merged_revision INTEGER,
  changed_at TEXT NOT NULL,
  PRIMARY KEY(uid,id),
  FOREIGN KEY(uid,knowledge_id,base_revision)
    REFERENCES knowledge_revisions(uid,knowledge_id,revision) ON DELETE CASCADE
);
CREATE INDEX focus_refs_by_item ON focus_memory_refs(uid,knowledge_id,changed_at DESC);
CREATE TRIGGER focus_refs_remove_on_source_deletion
AFTER DELETE ON knowledge_revisions
BEGIN
  DELETE FROM focus_memory_refs WHERE uid=OLD.uid AND knowledge_id=OLD.knowledge_id AND base_revision=OLD.revision;
END;

CREATE TABLE focus_setup_receipts (
  uid TEXT NOT NULL,
  request_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  token TEXT NOT NULL,
  PRIMARY KEY(uid,request_id)
);

-- An empty list preserves legacy access. Only an explicit owner policy narrows it.
ALTER TABLE agent_registry_agents ADD COLUMN quest_projects TEXT NOT NULL DEFAULT '[]'
  CHECK(json_valid(quest_projects) AND json_type(quest_projects)='array');

-- Focus introductions are separate from legacy public profile text.
CREATE TABLE focus_introductions (
  uid TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  party TEXT,
  version INTEGER NOT NULL CHECK(version>0)
);
CREATE INDEX focus_team_introductions ON focus_introductions(party) WHERE party IS NOT NULL;
CREATE TRIGGER focus_intro_unshare_after_leave
AFTER DELETE ON party_members
BEGIN
  UPDATE focus_introductions SET party=NULL,version=version+1 WHERE uid=OLD.uid AND party=OLD.party_id;
END;
