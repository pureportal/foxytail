import type { components, operations } from "./generated";

export type { components, paths, operations } from "./generated";
export type * from "./assistant";
export type * from "./protocol";
export type Identity = components["schemas"]["Identity"];
export type EpisodeCoordinates = components["schemas"]["EpisodeCoordinates"];
export type Library = components["schemas"]["Library"];
export type LibraryFolder = components["schemas"]["LibraryFolder"];
export type LibrarySection = components["schemas"]["Section"];
export type Upload = components["schemas"]["Upload"];
export type UploadTarget = components["schemas"]["UploadTarget"];
export type DiscoverItem = components["schemas"]["DiscoverItem"];
export type DiscoverPage = components["schemas"]["DiscoverPage"];
export type DiscoverGenre = components["schemas"]["DiscoverGenre"];
export type DiscoverSeason = components["schemas"]["DiscoverSeason"];
export type DiscoverDetails = components["schemas"]["DiscoverDetails"];
export type Item = components["schemas"]["Item"];
export type PlaylistSummary = components["schemas"]["PlaylistSummary"];
export type PlaylistPage = components["schemas"]["PlaylistPage"];
export type SmartPlaylistRules = components["schemas"]["SmartPlaylistRules"];
export type PlaylistCondition = components["schemas"]["PlaylistCondition"];
export type ArtworkRef = components["schemas"]["ArtworkRef"];
export type ArtworkKind = components["schemas"]["ArtworkKind"];
export type CatalogPage = components["schemas"]["CatalogPage"];
export type Collection = components["schemas"]["Collection"];
export type CollectionChoice = components["schemas"]["CollectionChoice"];
export type CollectionTarget = components["schemas"]["CollectionTarget"];
export type CollectionEntry = components["schemas"]["CollectionEntry"];
export type CollectionPage = components["schemas"]["CollectionPage"];
export type CollectionChoicePage = components["schemas"]["CollectionChoicePage"];
export type CollectionEntryPage = components["schemas"]["CollectionEntryPage"];
export type CollectionAction = components["schemas"]["CollectionAction"];
export type WatchlistPage = components["schemas"]["WatchlistPage"];
export type WatchlistTarget = components["schemas"]["WatchlistInput"]["target"];
export type WatchlistKind = NonNullable<
  NonNullable<operations["list_watchlist"]["parameters"]["query"]>["kind"]
>;
export type WatchlistSort = NonNullable<
  NonNullable<operations["list_watchlist"]["parameters"]["query"]>["sort"]
>;
export type ChoiceKind = NonNullable<
  operations["search_collection_choices"]["parameters"]["query"]
>["kind"];
export type Capabilities = components["schemas"]["Capabilities"];
export type Decision = components["schemas"]["Decision"];
export type Movie = components["schemas"]["Movie"];
export type FranchiseSummary = components["schemas"]["FranchiseSummary"];
export type StorageDisk = components["schemas"]["StorageDisk"];
export type FranchiseDetail = components["schemas"]["FranchiseDetail"];
export type FranchisePart = components["schemas"]["FranchisePart"];
export type MoviePage = components["schemas"]["MoviePage"];
export type MovieFacets = components["schemas"]["MovieFacets"];
export type MovieSort = NonNullable<
  NonNullable<operations["list_movies"]["parameters"]["query"]>["sort"]
>;
export type SortOrder = NonNullable<
  NonNullable<operations["list_movies"]["parameters"]["query"]>["order"]
>;
export type CatalogSection = NonNullable<
  NonNullable<operations["search_library"]["parameters"]["query"]>["section"]
>;
export type CatalogSort = NonNullable<
  NonNullable<operations["search_library"]["parameters"]["query"]>["sort"]
>;
export type WatchStatus = NonNullable<
  NonNullable<operations["list_movies"]["parameters"]["query"]>["status"]
>;
export type TitleCategory = components["schemas"]["TitleCategory"];
export type MovieDetail = components["schemas"]["MovieDetail"];
export type MovieEdition = components["schemas"]["MovieEdition"];
export type MovieVersion = components["schemas"]["MovieVersion"];
export type MovieVersionPage = components["schemas"]["MovieVersionPage"];
export type MoviePlayback = components["schemas"]["MoviePlayback"];
export type MoviePlaybackInput = components["schemas"]["MoviePlaybackInput"];
export type RemoteReceiver = components["schemas"]["RemoteReceiver"];
export type RemoteCommand = components["schemas"]["RemoteCommand"];
export type MovieReview = components["schemas"]["MovieReview"];
export type MovieReviewPage = components["schemas"]["MovieReviewPage"];
export type MovieMatch = components["schemas"]["MovieMatch"];
export type Chapter = components["schemas"]["Chapter"];
export type Segment = components["schemas"]["Segment"];
export type ExtraType = components["schemas"]["ExtraType"];
export type PlaybackSession = components["schemas"]["PlaybackSession"];
export type FileTracks = components["schemas"]["FileTracks"];
export type Track = components["schemas"]["Track"];
export type TitleDetails = components["schemas"]["TitleDetails"];
export type Person = components["schemas"]["Person"];
export type PersonSummary = components["schemas"]["PersonSummary"];
export type PersonTitle = components["schemas"]["PersonTitle"];
export type PersonDetail = components["schemas"]["PersonDetail"];
export type HomeRow = components["schemas"]["HomeRow"];
export type HomeRowKind = components["schemas"]["HomeRowKind"];
export type FollowedSeries = components["schemas"]["FollowedSeries"];
export type UpcomingEpisode = components["schemas"]["UpcomingEpisode"];
export type Notification = components["schemas"]["Notification"];
export type NotificationChoices = components["schemas"]["NotificationChoices"];
export type PushOptions = components["schemas"]["PushOptions"];
export type SegmentCorrection = components["schemas"]["SegmentCorrection"];
export type ReceiverPlayback = components["schemas"]["ReceiverPlayback"];
export type ReceiverTrack = components["schemas"]["ReceiverTrack"];
export type SidecarSubtitle = components["schemas"]["SidecarSubtitle"];
export type MediaRequest = components["schemas"]["MediaRequest"];
export type RequestState = components["schemas"]["RequestState"];
export type RequestSummary = components["schemas"]["RequestSummary"];
export type ReleasePage = components["schemas"]["ReleasePage"];
export type ReleaseSearchSummary = components["schemas"]["ReleaseSearchSummary"];
export type RequestPolicy = components["schemas"]["RequestPolicy"];
export type RequestQuotaUsage = components["schemas"]["RequestQuotaUsage"];
export type RequestPolicyProfile = components["schemas"]["RequestPolicyProfile"];
export type RequestPolicyProfilePage = components["schemas"]["RequestPolicyProfilePage"];
export type Device = components["schemas"]["Device"];
export type ClientTelemetry = components["schemas"]["ClientTelemetry"];
export type PlaybackRecord = components["schemas"]["PlaybackRecord"];
export type ActiveStream = components["schemas"]["ActiveStream"];
export type ActivityOverview = components["schemas"]["ActivityOverview"];
export type ServerLoad = components["schemas"]["ServerLoad"];
export type DeviceAuthorization = components["schemas"]["DeviceAuthorization"];
export type Integration = components["schemas"]["Integration"];
export type Download = components["schemas"]["Download"];
export type DownloadQueue = components["schemas"]["Downloads"];
export type Playlist = components["schemas"]["Playlist"];
export type MusicQueue = components["schemas"]["MusicQueue"];
export type VideoQueue = components["schemas"]["VideoQueue"];
export type VideoQueuePlayback = components["schemas"]["VideoQueuePlayback"];
export type MusicArtist = components["schemas"]["MusicArtist"];
export type MusicEntityKind = components["schemas"]["MusicEntityKind"];
export type MusicEntityMetadata = components["schemas"]["MusicEntityMetadata"];
export type MusicEntityHistory = components["schemas"]["MusicEntityHistory"];
export type MusicEntityHistoryPage = components["schemas"]["Page_MusicEntityHistory"];
export type MusicCredit = components["schemas"]["MusicCredit"];
export type MusicRelease = components["schemas"]["MusicRelease"];
export type MusicFacets = components["schemas"]["MusicFacets"];
export type MusicReleaseDetail = components["schemas"]["MusicReleaseDetail"];
export type MusicTrack = components["schemas"]["MusicTrack"];
export type MusicArtistPage = components["schemas"]["MusicArtistPage"];
export type MusicReleasePage = components["schemas"]["MusicReleasePage"];
export type MusicTrackPage = components["schemas"]["MusicTrackPage"];
export type TelevisionSeries = components["schemas"]["TelevisionSeries"];
export type TelevisionSeriesDetail = components["schemas"]["TelevisionSeriesDetail"];
export type TelevisionSeriesPage = components["schemas"]["TelevisionSeriesPage"];
export type TelevisionFacets = components["schemas"]["TelevisionFacets"];
export type SeriesSort = NonNullable<
  NonNullable<operations["list_series"]["parameters"]["query"]>["sort"]
>;
export type TelevisionEpisode = components["schemas"]["TelevisionEpisode"];
export type TelevisionEpisodePage = components["schemas"]["TelevisionEpisodePage"];
export type TelevisionNext = components["schemas"]["TelevisionNext"];
export type TelevisionReviewPage = components["schemas"]["TelevisionReviewPage"];
export type TelevisionMatch = components["schemas"]["TelevisionMatch"];
export type TelevisionOrder = components["schemas"]["TelevisionOrder"];
export type TelevisionOrderDefinition = components["schemas"]["OrderDefinition"];
export type TelevisionOrderEntry = components["schemas"]["OrderEntry"];
export type TelevisionOrderSelection = components["schemas"]["OrderSelection"];
export type TelevisionExpectedCatalog = components["schemas"]["ExpectedCatalog"];
export type TelevisionExpectedEpisode = components["schemas"]["TelevisionExpectedEpisode"];
export type TelevisionEpisodeChoice = components["schemas"]["EpisodeChoice"];
export type TelevisionEpisodeChoicePage = components["schemas"]["EpisodeChoicePage"];
export type TelevisionHistoryPage = components["schemas"]["TelevisionHistoryPage"];

export type ReleaseCandidate = components["schemas"]["ReleaseCandidate"];
export type ReleaseFormat = components["schemas"]["ReleaseFormat"];
export type ReleasePolicy = components["schemas"]["ReleasePolicy"];
export type ReleasePreferences = components["schemas"]["ReleasePreferences"];
export type ReleaseFeature = components["schemas"]["ReleaseFeature"];
export type FeatureChoice = components["schemas"]["FeatureChoice"];
export type VersionChoice = components["schemas"]["VersionChoice"];
export type WantedVersions = components["schemas"]["WantedVersions"];
export type WantedSettings = components["schemas"]["WantedSettings"];
export type Wanted = components["schemas"]["Wanted"];
export type DiscoverVersion = components["schemas"]["DiscoverVersion"];
export type NamingPreview = components["schemas"]["NamingPreview"];
export type NamingScheme = components["schemas"]["NamingScheme"];
export type NamingSettings = components["schemas"]["NamingSettings"];
export type SearchMonitor = components["schemas"]["SearchMonitor"];
export type ScanSchedule = components["schemas"]["ScanSchedule"];
export type StorageBalance = components["schemas"]["StorageBalance"];
export type BalanceSettings = components["schemas"]["BalanceSettings"];
export type BalanceStrategy = components["schemas"]["BalanceStrategy"];
export type BalanceRun = components["schemas"]["BalanceRun"];
export type BalanceDisk = components["schemas"]["BalanceDisk"];
export type BalanceFolder = components["schemas"]["BalanceFolder"];
export type BalanceMove = components["schemas"]["BalanceMove"];
export type BalancePlan = components["schemas"]["BalancePlan"];
export type PlannedMove = components["schemas"]["PlannedMove"];

export type ProviderSearchInput = components["schemas"]["ProviderSearchInput"];
export type ProviderRequestInput = components["schemas"]["ProviderRequestInput"];
export type Job = components["schemas"]["Job"];
export type SearchProvider = components["schemas"]["SearchProvider"];
export type SearchHit = components["schemas"]["SearchHit"];
export type SearchPage = components["schemas"]["SearchPage"];
export type RequestScope = components["schemas"]["RequestScope"];
export type ImportReview = components["schemas"]["ImportReview"];
export type OfflineDownload = components["schemas"]["OfflineDownload"];
export type OfflineMetadata = components["schemas"]["OfflineMetadata"];
export type OfflineSubtitle = components["schemas"]["OfflineSubtitle"];
export type OfflineProgress = components["schemas"]["OfflineProgress"];
export type OfflineCopyStatus = components["schemas"]["OfflineCopyStatus"];
export type Book = components["schemas"]["Book"];
export type BookPage = components["schemas"]["BookPage"];
export type BookSeries = components["schemas"]["BookSeries"];
export type BookSeriesPage = components["schemas"]["BookSeriesPage"];
export type BookFacets = components["schemas"]["BookFacets"];
export type BookCategoryCount = components["schemas"]["BookCategoryCount"];
export type BookCategory = components["schemas"]["BookCategory"];
export type BookSort = NonNullable<
  NonNullable<operations["list_books"]["parameters"]["query"]>["sort"]
>;
export type BookReader = components["schemas"]["BookReader"];
export type BookFile = components["schemas"]["BookFile"];
export type BookDetail = components["schemas"]["BookDetail"];
export type BookProgress = components["schemas"]["BookProgress"];
export type BookProgressInput = components["schemas"]["BookProgressInput"];
export type BookText = components["schemas"]["BookText"];
export type BookTextSection = components["schemas"]["BookTextSection"];
export type BookTextBlock = components["schemas"]["BookTextBlock"];
export type YoutubeVideo = components["schemas"]["YoutubeVideo"];
export type YoutubeChannel = components["schemas"]["YoutubeChannel"];
export type YoutubePlaylist = components["schemas"]["YoutubePlaylist"];
export type YoutubeChapter = components["schemas"]["YoutubeChapter"];
export type YoutubeVideoDetail = components["schemas"]["YoutubeVideoDetail"];
export type YoutubeChannelPage = components["schemas"]["YoutubeChannelPage"];
export type YoutubePlaylistPage = components["schemas"]["YoutubePlaylistPage"];
export type YoutubeVideoPage = components["schemas"]["YoutubeVideoPage"];
export type YoutubeHome = components["schemas"]["YoutubeHome"];
export type YoutubeLibrary = components["schemas"]["YoutubeLibrary"];
export type YoutubeSearchResults = components["schemas"]["YoutubeSearchResults"];
export type YoutubeAccount = components["schemas"]["YoutubeAccount"];
export type YoutubeSetup = components["schemas"]["YoutubeSetup"];
export type YoutubeRating = components["schemas"]["YoutubeRating"];
export type YoutubeUploadKind = NonNullable<
  NonNullable<operations["get_youtube_channel_videos"]["parameters"]["query"]>["kind"]
>;
export type PlaybackLanguages = components["schemas"]["PlaybackLanguages"];
export type LanguageDefaults = components["schemas"]["LanguageDefaults"];
export type SubtitleMode = components["schemas"]["SubtitleMode"];
export type TitleLanguages = components["schemas"]["TitleLanguages"];
