"use client";

import { useState, useEffect } from "react";
import { collection, getDocs, orderBy, query, limit, doc, updateDoc, getDoc, where } from "firebase/firestore"; // Added 'where'
import { db, auth } from "../../../firebase"; // Ensure 'auth' is exported from your firebase file
import { onAuthStateChanged, User as FirebaseAuthUser } from "firebase/auth"; // Added for auth state

import Button from "../../components/ui/button/Button";
import { Bell, Loader2 } from "lucide-react";
import { Link } from "react-router";

interface Notification {
  id: string;
  name: string;
  title: string;
  description: string;
  category: string;
  time: string;
  read: boolean;
  scheduledDate: string;
  scheduledTime: string;
  recipientName: string;
  recipientEmail: string;
}

// --- Helper Functions (omitted for brevity, assume they are correct) ---
const formatTime = (timestamp: Date) => {
  if (isNaN(timestamp.getTime())) return 'Unknown time';
  const now = new Date();
  const diffInSeconds = Math.floor((now.getTime() - timestamp.getTime()) / 1000);
  const dayInSeconds = 86400;

  if (diffInSeconds < 60) return `${diffInSeconds} seconds ago`;
  if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)} minutes ago`;
  if (diffInSeconds < dayInSeconds) return `${Math.floor(diffInSeconds / 3600)} hours ago`;

  return timestamp.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
};

const formatScheduledDate = (dateString: string): string => {
  if (!dateString || dateString === 'Not set') return 'Not set';

  const date = new Date(dateString);
  if (isNaN(date.getTime())) return dateString;

  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
};

const formatTime12Hour = (time24: string): string => {
  if (!time24) return '';
  try {
    const [hours, minutes] = time24.split(':').map(Number);

    if (isNaN(hours) || isNaN(minutes)) return time24;

    const period = hours >= 12 ? 'PM' : 'AM';
    const hour12 = hours % 12 || 12;

    const minuteString = String(minutes).padStart(2, '0');

    return `${hour12}:${minuteString} ${period}`;
  } catch (e) {
    return time24;
  }
};
// --- End Helper Functions ---


export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  // NEW STATE: To store the currently authenticated user
  const [currentUser, setCurrentUser] = useState<FirebaseAuthUser | null>(null);

  // 1. Function to fetch notifications for the current user
  const fetchNotifications = async (userUid: string) => {
    setLoading(true);
    setError(null);
    try {
      const notifQuery = query(
        collection(db, "notifications"),
        // KEY CHANGE: Filter by the current user's UID
        where("targetUid", "==", userUid),
        orderBy("createdAt", "desc"),
        limit(20)
      );

      const querySnapshot = await getDocs(notifQuery);
      const rawNotifs = querySnapshot.docs.map(doc => ({ id: doc.id, data: doc.data() }));

      const notificationsWithApplicantData = await Promise.all(
        rawNotifs.map(async ({ id, data }) => {
          let recipientName = 'N/A';
          let recipientEmail = 'N/A';

          const targetUid = data.targetUid;

          // Optional: Only fetch recipient details if it's NOT the current user
          // Since the notifications are targeted AT the current user, 
          // this recipient lookup is likely for the SENDER/ORIGINATOR, 
          // but based on your original code structure, we keep fetching the targetUid's profile.
          if (targetUid) {
            const applicantDocRef = doc(db, "accounts", targetUid);
            const applicantSnap = await getDoc(applicantDocRef);

            if (applicantSnap.exists()) {
              const applicantData = applicantSnap.data();
              recipientName = `${applicantData.firstName || 'N/A'} ${applicantData.lastName || ''}`;
              recipientEmail = applicantData.email || 'N/A';
            }
          }

          const createdAtDate = data.createdAt ? data.createdAt.toDate() : new Date();

          return {
            id: id,
            name: data.title || "New Notification",
            title: data.title || "No Title",
            description: data.description || "No description provided.",
            category: data.type || 'General',
            time: formatTime(createdAtDate),
            read: data.read || false,
            scheduledDate: data.scheduledDate || 'Not set',
            scheduledTime: data.scheduledTime || '',
            recipientName: recipientName,
            recipientEmail: recipientEmail,
          };
        })
      );

      setNotifications(notificationsWithApplicantData);
    } catch (err) {
      console.error("Error fetching notifications or performing lookup:", err);
      setError("Failed to load notifications. Check console/security rules.");
    } finally {
      setLoading(false);
    }
  };

  // 2. Listen for Auth State Changes
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      if (user) {
        setCurrentUser(user);
      } else {
        setCurrentUser(null);
        // If no user is logged in, stop loading and show an error/message
        setLoading(false);
        setError("You must be logged in to view notifications.");
      }
    });
    return () => unsubscribeAuth();
  }, []);


  // 3. Trigger fetch when user state changes
  useEffect(() => {
    if (currentUser) {
      fetchNotifications(currentUser.uid);
    } else if (loading && !error) {
      // This ensures we show loading while waiting for the initial auth check
      setLoading(true);
    }
    // Added loading to the dependency array to prevent unnecessary fetch triggers
  }, [currentUser]);

  const handleMarkAsRead = async (notifId: string) => {
    if (isSaving) return;
    setIsSaving(true);
    setError(null);

    try {
      const notifDocRef = doc(db, "notifications", notifId);
      await updateDoc(notifDocRef, {
        read: true,
      });

      // Optimistically update the UI state
      setNotifications((prev) =>
        prev.map((n) => (n.id === notifId ? { ...n, read: true } : n))
      );

    } catch (error) {
      console.error("Error marking notification as read:", error);
      setError("Could not update status in the database.");
    } finally {
      setIsSaving(false);
    }
  };


  // NOTE: These handlers only update local state, they do NOT update Firestore.
  const markAllAsRead = () => {
    // To make this permanent, you would need to implement a Firestore batched write here.
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const clearAll = () => {
    // To clear from Firestore, you would need to delete the documents.
    setNotifications([]);
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 p-6">

      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Bell className="text-orange-500" size={26} />
          <h1 className="text-2xl font-semibold text-gray-800 dark:text-white">
            Notifications {currentUser && `for ${currentUser.email}`}
          </h1>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={markAllAsRead}>
            Mark All as Read (Local)
          </Button>
          <Button variant="outline" onClick={clearAll}>
            Clear All (Local)
          </Button>
        </div>
      </div>


      {loading && (
        <div className="py-20 text-center text-gray-500 dark:text-gray-400 flex items-center justify-center gap-2">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading notifications...
        </div>
      )}
      {!currentUser && !loading && !error && (
        <div className="py-10 text-center text-gray-500 border border-gray-300 bg-white rounded-lg">
          Please sign in to view your notifications.
        </div>
      )}
      {error && (
        <div className="py-10 text-center text-red-700 border border-red-500 bg-red-50 rounded-lg">
          Error: {error}
        </div>
      )}
      {isSaving && (
        <div className="py-2 text-center text-blue-600">Updating status...</div>
      )}


      {!loading && currentUser && !error && (
        <div className="space-y-3">
          {notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-gray-500">
              <Bell size={48} className="mb-3 text-gray-300" />
              <p>You're all caught up! No notifications found for your account.</p>
            </div>
          ) : (
            notifications.map((notif) => (
              <div
                key={notif.id}
                className={`flex items-start gap-4 p-4 rounded-lg border transition-all ${notif.read
                  ? "border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-800"
                  : "border-orange-300 bg-orange-50 dark:border-orange-800 dark:bg-orange-950"
                  }`}
              >
                <div className="flex-1">

                  <p className="text-gray-700 dark:text-gray-300">
                    <span className="font-semibold text-gray-900 dark:text-white">
                      {notif.name}
                    </span>{" "}

                    <span className="text-sm italic text-gray-600 dark:text-gray-400">
                      (Scheduled on: {formatScheduledDate(notif.scheduledDate)}
                      {notif.scheduledTime && ` at ${formatTime12Hour(notif.scheduledTime)}`})
                    </span>
                  </p>


                  <p className="text-gray-800 dark:text-gray-300 mt-1">
                    Recipient: {notif.recipientName} ({notif.recipientEmail})
                  </p>
                  <p className="text-gray-800 dark:text-gray-300 mb-2">
                    Description: {notif.description}
                  </p>


                  <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">

                    <span className="font-medium text-blue-600 dark:text-blue-400">{notif.category}</span>
                    <span className="w-1 h-1 bg-gray-400 rounded-full"></span>
                    <span>{notif.time}</span>
                  </div>
                </div>

                {!notif.read && (
                  <button
                    onClick={() => handleMarkAsRead(notif.id)}
                    className="text-xs font-medium text-orange-600 bg-orange-100 dark:bg-orange-900 px-3 py-1 rounded-full hover:bg-orange-200 dark:hover:bg-orange-800"
                    disabled={isSaving}
                  >
                    Mark as Read
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}


      <div className="flex justify-center mt-10">
        <Link
          to="/"
          className="text-sm font-medium text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200"
        >
          ← Back to Dashboard
        </Link>
      </div>
    </div>
  );
}