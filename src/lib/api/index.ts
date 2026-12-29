export {
  authWithUsernameAndPassword,
  currentUser,
  logoutCurrentUser,
  isSessionRejected,
  endSession,
  onUserGone,
  createUserWithPassword,
  isAdmin,
  getUserByEmail,
  listAllUsers,
  authRefresh,
  updateUserAvatar,
  adminAuthRefresh,
  listAuthMethods,
  startOAuthFlow,
  sendResetPasswordRequest,
  requestEmailVerification,
  watchUserChanges,
} from '@src/lib/api/pocketbase/auth.ts';

export {
  getTrip,
  listCollaborators,
  createTrip,
  getAttachmentUrl,
  updateTrip,
  uploadTripCoverImage,
  deleteTrip,
  addCollaborators,
  deleteCollaborator,
  exportTripData,
  importTripData,
  listUpcomingTrips,
  listPastTrips,
  listAllTrips,
  listTripsByYear,
  saveTripNotes,
  exportCalendar,
} from '@src/lib/api/pocketbase/trips.ts';

export {
  listActivities,
  listActivitiesByYear,
  createActivityEntry,
  updateActivityEntry,
  deleteActivity,
  saveActivityAttachments,
  deleteActivityAttachments,
} from '@src/lib/api/pocketbase/activities.ts';

export {
  loadCities,
  loadAirports,
  loadAirlines,
  countPlaces,
  countAirports,
  countAirlines,
  searchPlaces,
  searchAirports,
  searchAirlines,
} from '@src/lib/api/pocketbase/lists.ts';

export {
  getSmtpSettings,
  updateSmtpSettings,
  sendTestEmail,
  getUsersMetadata,
  setOAuth2Provider,
  updateUser,
  updateUserAdminAction,
  deleteUserAdminAction,
  updateAdminUser,
  areSignupsEnabled,
  disableUserSignups,
  enableUserSignups,
  setEmailVerificationRequired,
  disablePasswordAuth,
  enablePasswordAuth,
  disableOAuth2Provider,
  sendUserAccountInvitation,
  getSettingsForKey,
  setSettingsForKey,
} from '@src/lib/api/pocketbase/settings.ts';

export {
  sendCollaborationInvitation,
  listInvitations,
  invitationAction,
  listTripInvitations,
  cancelTripInvitation,
} from '@src/lib/api/pocketbase/invitations.ts';

export { pocketBaseUrl as apiUrl } from '@src/lib/api/pocketbase/pocketbase.ts';
export {
  listTransportations,
  listTransportationsByYear,
  createTransportationEntry,
  saveTransportationAttachments,
  deleteTransportation,
  deleteTransportationAttachment,
} from '@src/lib/api/pocketbase/transportations.ts';

export {
  deleteLodging,
  updateLodgingEntry,
  createLodgingEntry,
  saveLodgingAttachments,
  listLodgings,
  listLodgingsByYear,
  deleteLodgingAttachments,
} from '@src/lib/api/pocketbase/lodgings.ts';

export {
  getTripAttachments,
  deleteAttachment,
  renameAttachment,
  uploadAttachments,
  getHtmlFile,
  openableFileUrl,
  attachmentFileName,
} from '@src/lib/api/pocketbase/attachments.ts';

export {
  listExpenses,
  getTripExpenseSummary,
  getExpenseSummaryForYear,
  listExpenseTripsByYear,
  createExpense,
  updateExpense,
  deleteExpense,
  addAttachmentsToExpense,
} from '@src/lib/api/pocketbase/expenses.ts';

export {
  listTripListItems,
  listPackingLists,
  createListItem,
  updateListItem,
  deleteListItem,
  type ListItemValues,
  type PackingList,
} from '@src/lib/api/pocketbase/list_items.ts';

export {
  createJournalNote,
  deleteJournalNote,
  listTripJournal,
  listTripsWithMyNotes,
  updateJournalNote,
} from '@src/lib/api/pocketbase/journal.ts';

export {
  getFlightRoute,
  getFlightStatus,
  type FlightRoute,
  type FlightStatus,
  type FlightStatusState,
} from '@src/lib/api/pocketbase/flights.ts';

export {
  saveTransportation,
  saveLodging,
  saveActivity,
  type SaveEntityPayload,
  type SaveEntityExpense,
} from '@src/lib/api/pocketbase/save_entity.ts';

export {
  createTravellerProfile,
  getTravellerProfile,
  getMyTravellerProfile,
  upsertMyTravellerProfile,
  listTravellerProfiles,
  listTripTravellerProfiles,
  updateTravellerProfile,
  deleteTravellerProfile,
  removeTravellerManager,
  sharesInTheWay,
  uploadTravellerAttachments,
} from '@src/lib/api/pocketbase/traveller_profiles.ts';

export {
  listAllTravellers,
  previewTravellerMerge,
  mergeTravellers,
  previewTravellerDeletion,
  deleteTravellerAdminAction,
} from '@src/lib/api/pocketbase/traveller_admin.ts';

export {
  listNotifications,
  markNotificationsAsRead,
  markNotificationAsRead,
  createAnnouncement,
  listAnnouncements,
} from '@src/lib/api/pocketbase/notifications.ts';

export {
  getPushState,
  testPushDevice,
  PUSH_GROUPS,
  type PushDevice,
  type PushGroup,
  type PushState,
} from '@src/lib/api/pocketbase/push.ts';

export * from '@src/lib/api/pocketbase/assistant.ts';

export {
  explorePlaces,
  getPlacesExplorerStatus,
  refreshPlacesExplorer,
  suggestPlaces,
  type ExploreArea,
  type ExplorePlace,
  type ExplorePoint,
  type ExploreResult,
  type PlacesExplorerStatus,
  type PlacesOnly,
  type PlaceSuggestion,
  type ExploreSearch,
} from '@src/lib/api/pocketbase/explore.ts';

export {
  listTripAlbums,
  listTripsWithAlbums,
  checkAlbumLink,
  addTripAlbum,
  removeTripAlbum,
  listTripPhotos,
  fetchTripPhoto,
  checkImmichServer,
  type ImmichServerCheck,
} from '@src/lib/api/pocketbase/photos.ts';

export {
  getAirTrailStatus,
  connectAirTrail,
  disconnectAirTrail,
  listAirTrailFlights,
  addFlightToAirTrail,
  listAirTrailLinks,
  linkAirTrailFlight,
  unlinkAirTrailFlight,
  checkAirTrailServer,
  type AirTrailServerCheck,
} from '@src/lib/api/pocketbase/airtrail.ts';
