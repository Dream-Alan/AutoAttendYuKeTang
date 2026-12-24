const got = require("got");
const { CookieJar } = require("tough-cookie");
const sendNotify = require("./sendNotify");
const moment = require("moment");

let count = 0;

const cookieJar = new CookieJar();

let startTime = undefined;

const customGot = got.extend({
  cookieJar,
  timeout: 10000,
});

const successLessons = new Set();

const api = {
  getOnLessonData:
    "https://changjiang.yuketang.cn/v/course_meta/on_lesson_courses",
  attendLesson: "https://changjiang.yuketang.cn/v/lesson/lesson_info_v2",
  attendLessonV3: "https://changjiang.yuketang.cn/api/v3/lesson/checkin",
  getOnLessonDataV3:
    "https://changjiang.yuketang.cn/api/v3/classroom/on-lesson",
};

const initCookie = async (rawCookie) => {
  const trimmed = rawCookie.trim();
  if (trimmed.includes("=")) {
    const parts = trimmed
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      await cookieJar.setCookie(part, "https://changjiang.yuketang.cn");
    }
  } else {
    await cookieJar.setCookie(
      `sessionid=${trimmed}`,
      "https://changjiang.yuketang.cn"
    );
  }
};

const getOnLessonInfo = async () => {
  const res = await customGot(api.getOnLessonData).json();
  const on_lessons = res?.data?.on_lessons;
  return on_lessons && on_lessons.length > 0 ? on_lessons : false;
};

const getOnLessonInfoV3 = async () => {
  const res = await customGot(api.getOnLessonDataV3).json();
  const onLessonClassrooms = res?.data?.onLessonClassrooms;
  return onLessonClassrooms && onLessonClassrooms.length > 0
    ? onLessonClassrooms
    : false;
};

const attendLessonV3Request = (lessonId) =>
  customGot(api.attendLessonV3, {
    method: "POST",
    json: {
      source: 1,
      lessonId,
    },
  }).json();

const attendLessonV3 = async ({ lessonId, classroomId, courseName }) => {
  const data = await attendLessonV3Request(lessonId);
  const { code } = data;
  const success = code === 0;
  if (success) {
    console.log("Success: ", courseName);
    if (!successLessons.has(classroomId)) {
      sendNotify("YuKeTang: success", courseName);
      successLessons.add(classroomId);
    }
  } else {
    console.log("Error: ", data);
    sendNotify("YukeTang: Error", JSON.stringify(data, null, 2));
  }
};

const attendLesson = async ({ lesson_id, classroom }) => {
  const data = await customGot(api.attendLesson, {
    searchParams: { lesson_id, source: 1 },
  }).json();
  const name = classroom?.course?.name;
  const { success } = data;
  if (success) {
    console.log("Success: ", name);
    if (!successLessons.has(lesson_id)) {
      sendNotify("YuKeTang: success", name);
      successLessons.add(lesson_id);
    }
  } else {
    console.log("Error: ", data);
    sendNotify("YukeTang: Error", JSON.stringify(data, null, 2));
  }
};

const execCheckIn = async () => {
  console.log(`Number of executions: ${++count}`);
  if (count <= 1) {
    startTime = moment();
  } else {
    const nowTime = moment();
    if (nowTime.diff(startTime, "minute") > 320) {
      sendNotify("YukeTang: End", nowTime.format("YYYY-MM-DD HH:mm:ss"));
      return;
    }
  }
  setTimeout(execCheckIn, 1000 * 20);

  let lessonInfo = false;
  let lessonInfoV3 = false;

  try {
    lessonInfo = await getOnLessonInfo();
  } catch (err) {
    console.log(
      "GetOnInfo V2 Failed:",
      err.response?.statusCode || err.message,
      err.response?.body || ""
    );
  }

  try {
    lessonInfoV3 = await getOnLessonInfoV3();
  } catch (err) {
    console.log(
      "GetOnInfo V3 Failed:",
      err.response?.statusCode || err.message,
      err.response?.body || ""
    );
  }

  if (!lessonInfo && !lessonInfoV3) {
    return;
  }

  try {
    lessonInfo && lessonInfo.forEach((lesson) => attendLesson(lesson));
    lessonInfoV3 && lessonInfoV3.forEach((lesson) => attendLessonV3(lesson));
  } catch (err) {
    console.log("Attend Failed:", err);
  }
};

const startUp = async () => {
  const { USER_INFO } = process.env;
  if (!USER_INFO || !USER_INFO.trim()) {
    console.log("Failed: USER_INFO (sessionid) not provided.");
    process.exit(1);
  }
  await initCookie(USER_INFO);
  console.log("Cookie initialized, starting check-in loop...");
  sendNotify("YukeTang: Start", new Date().toLocaleString("zh-CN"));
  execCheckIn();
};

startUp();
