# ELN Conventions

SciLog exports logbooks as `.eln` archives using the conventions below. It can also [import archives](#importing) from SciLog and openBIS.

- The structure roughly follows the [ELN File format](https://github.com/TheELNConsortium/TheELNFileFormat/blob/master/SPECIFICATION.md) (i.e. a zipped RO-Crate with an `.eln` extension).
- More informative types than `Dataset` (e.g. `Book` and `Message`) are used instead of the `genre` property to distinguish between ELN concepts.
- Multiple `@type` values, e.g. `[Book, Dataset]`, are supported for best-effort compatibility with the ELN file format.

## Structure of a logbook

A logbook is a collection of messages. A message may have several comments. Both messages and comments may have attached files.
We found the following schema.org types appropriate for these entities:

| ELN Concept | schema.org class                              |
| ----------- | --------------------------------------------- |
| Logbook     | [Book](https://schema.org/Book)               |
| Message     | [Message](https://schema.org/Message)         |
| Comment     | [Comment](https://schema.org/Comment)         |
| File        | [MediaObject](https://schema.org/MediaObject) |

We note that all the above types inherit from CreativeWork.

### How are the entities related?

- A Logbook (`Book`) has `Message`s through the [`hasPart`](https://schema.org/hasPart) property.
- A `Message` has `Comment`s through the [`comment`](https://schema.org/comment) property. The message also lists its comments in [`hasPart`](https://schema.org/hasPart), as the [ELN File Format](https://github.com/TheELNConsortium/TheELNFileFormat/blob/master/SPECIFICATION.md#the-rest) requires.
- Messages and Comments have files (i.e. `MediaObject`s) through the [`hasPart`](https://schema.org/hasPart) property.
(`MediaObject` is aliased to `File` in the [ro-crate context](https://w3id.org/ro/crate/1.2/context))

Visually:

```mermaid
---
title: Logbook entity-relations
---
erDiagram
    Book ||--o{ Message : hasPart
    Message ||--o{ Comment : "comment, hasPart"
    Message ||--o{ MediaObject : hasPart
    Comment ||--o{ MediaObject : hasPart
    Message ||--o| Person : author
    Comment ||--o| Person : author
    Book ||--o| Person : author
```

### Properties of the entities

The Logbook is our container type. It has a title, author / creator, description, and create/update timestamps.
We map these to the following schema.org properties:

| Logbook property | schema.org property                           |
| ---------------- | --------------------------------------------- |
| created at       | [dateCreated](https://schema.org/dateCreated) |
| title            | [name](https://schema.org/name)               |
| description      | [description](https://schema.org/description) |
| creator/author   | [author](https://schema.org/author)           |

Messages and comments have the same properties:

| Message / Comment property | schema.org property                                                |
| -------------------------- | ------------------------------------------------------------------ |
| created at                 | [dateCreated](https://schema.org/dateCreated)                      |
| HTML text content          | [text](https://schema.org/text)                                    |
|                            | [`encodingFormat`](https://schema.org/encodingFormat): `text/html` |
| tags                       | [keywords](https://schema.org/keywords)                              |
| author                     | [author](https://schema.org/author)                                |

An `author` is represented by a schema.org `Person`.

Finally, a File may have the usual [metadata properties](https://github.com/TheELNConsortium/TheELNFileFormat/blob/master/SPECIFICATION.md#example-file) as described in the ELN file format.

### How are attached files included?

Again, we follow the ELN file format: a `Message` or a `Comment` will have an `@id` of a local directory name. As directory nodes in RO-Crate are [required](https://www.researchobject.org/ro-crate/specification/1.2/data-entities.html#directory-data-entity) to have the `Dataset` type, we will also have `Dataset` as an additional type in the `@type` array. All the files attached to the message/comment will be placed in the directory and will have local identifiers as well.

## Importing

To create a logbook at a chosen location, send a SciLog `.eln` archive or an openBIS `.zip` export to `POST /logbooks/import/eln?location-id=<id>`. Upload the archive in the `file` field of a `multipart/form-data` request.

- SciLog checks the archive structure, RO-Crate metadata and presence of referenced files. Unsupported formats and validation errors return HTTP 422 with a list of errors.
- SciLog verifies each declared `sha256` checksum. SciLog archives require a checksum for each file. For openBIS files without one, SciLog computes it during import.
- When available, the original author and creation date become tags on imported records. The `eln:created:YYYY-MM-DD` tag uses the UTC calendar date and omits the time of day.
- A partial import is not rolled back automatically; a half-imported logbook can be deleted manually.

For importing from the web UI, see the [User Guide](../user-guide/dashboard.md#importing-from-an-eln-archive).

## Example
[example.eln](./example.eln) is a complete example logbook exported as ELN according to the conventions above. It is a ZIP archive — unzip it to inspect its `ro-crate-metadata.json` and the HTML preview (generated by [ro-crate-html](https://www.npmjs.com/package/ro-crate-html)) it contains.
