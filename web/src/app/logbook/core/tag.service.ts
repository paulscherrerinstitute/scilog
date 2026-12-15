import { Injectable } from '@angular/core';
import { TagDataService } from '@shared/remote-data.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { TagsStat, TagsReport } from '@model/tags';
import _ from 'lodash';

@Injectable({
  providedIn: 'root',
})
export class TagService {
  private loadedFor?: string;
  private pending?: { book: object; result: Promise<void> };
  private tags: string[] = [];
  private tagStat: TagsStat[] = [];
  private tagReport: TagsReport = {
    recently: [],
    mostUsed: [],
    all: [],
  };
  private _lastUsedTags: string[] = [];
  constructor(
    private tagDataService: TagDataService,
    private logbookInfoService: LogbookInfoService,
  ) {}

  private async _getTagsFromDB(): Promise<void> {
    const book = this.logbookInfoService.logbookInfo;
    if (book && this.pending?.book === book) return this.pending.result;
    this.loadedFor = undefined;
    this.tagStat = [];
    if (!book) return;
    const result = this.tagDataService.getTags(book.id).then((tags) => {
      if (this.logbookInfoService.logbookInfo !== book) return;
      this.tagStat = tags;
      this.loadedFor = book.id;
    });
    this.pending = { book, result };
    try {
      await result;
    } finally {
      if (this.pending?.result === result) this.pending = undefined;
    }
  }

  async getTags() {
    console.log(this.tags);
    if (!this.loadedFor || this.loadedFor !== this.logbookInfoService.logbookInfo?.id) {
      await this.updateTags();
    }
    this.tags = [];
    this.tagStat.forEach((tag) => {
      this.tags.push(tag.name);
    });
    return this.tags;
  }

  get lastUsedTags() {
    // last tags used by the user
    // note that this might not be the same as getLastTags
    return this._lastUsedTags;
  }

  set lastUsedTags(tags: string[]) {
    this._lastUsedTags = tags;
    this.addTags(tags);
    //TODO: add lastUsedTags to userPreferences
  }

  async getLastTags(config: any): Promise<string[]> {
    // get tags from last snippet entry in logbook
    let _lastTags: string[] = [];
    let snippet = await this.tagDataService.getLastEntry(config);
    if (snippet.length > 0) {
      if (snippet[0].tags) {
        _lastTags = snippet[0].tags;
      }
    }
    return _lastTags;
  }

  async updateTags() {
    await this._getTagsFromDB();
  }

  addTags(tags: string[]) {
    tags.forEach((tag) => {
      this.addTag(tag);
    });
    this.tagStat = _.orderBy(this.tagStat, ['count'], ['desc']);
    console.log(this.tagStat);
  }

  private addTag(tag: string) {
    let tagStatEntry = this.tagStat.find((e) => {
      return e.name == tag;
    });
    typeof tagStatEntry == 'undefined'
      ? this.tagStat.push({ name: tag, count: 1 })
      : (tagStatEntry.count += 1);
  }
}
